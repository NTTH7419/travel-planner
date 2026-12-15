// The agent command end to end on the 12 dev requests, with a fake model:
// the published eval.mjs scores the plans and the tool log it writes. No
// network and no real model.

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { contextOf, parseRequestLine } from "../src/agent/cli/request-line.js";
import { runRequests } from "../src/agent/cli/run-requests.js";
import type { ModelRequest } from "../src/agent/model.js";
import { SCORING_SYSTEM_PROMPT } from "../src/agent/prompts.js";
import { publishedData, root } from "./eval-runner.js";
import { FakeModel } from "./fake-model.js";

const devRequests = join(publishedData, "travel-eval/dev-set/requests.jsonl");
const evalScript = join(root, "data/travel-eval/eval.mjs");

interface PromptData {
  days: { date: string; from: string; to: string }[];
  members?: { alias: string }[];
  places: { id: string }[];
}

// Answers either prompt like a cooperative model: the first 10 places, each
// member scored, and the places shared out over the days in turn.
function cooperative(request: ModelRequest): string {
  const data = JSON.parse(request.userPrompt) as PromptData;
  if (request.systemPrompt === SCORING_SYSTEM_PROMPT) {
    const places = data.places.slice(0, 10).map(({ id }) => ({
      placeId: id,
      scores: data.members!.map(({ alias }) => ({
        alias,
        score: 5,
        reason: "It fits.",
      })),
    }));
    const dayFrame = data.days.map(({ date, from, to }) => ({
      date,
      blocks: [{ start: from, end: to, activity: "Explore" }],
    }));
    return JSON.stringify({ places, dayFrame });
  }
  const days = data.days.map(({ date }, day) => ({
    date,
    placeIds: data.places
      .map(({ id }) => id)
      .filter((_, index) => index % data.days.length === day),
  }));
  return JSON.stringify({ days });
}

function readJsonl<T>(path: string): T[] {
  const text = readFileSync(path, "utf8");
  const lines = text.split("\n").filter((line) => line !== "");
  return lines.map((line) => JSON.parse(line) as T);
}

describe("parseRequestLine", () => {
  it("reads every dev request", () => {
    const lines = readFileSync(devRequests, "utf8").trim().split("\n");
    const parsed = lines.map(parseRequestLine);
    expect(parsed.filter(({ ok }) => !ok)).toEqual([]);
  });

  it("keeps member ids as aliases and leaves caps unset when missing", () => {
    const line = JSON.stringify({
      id: "x1",
      asOf: "2026-12-14",
      dates: ["2026-12-15"],
      hours: { from: "09:00", to: "20:00" },
      startingPoint: "p017",
      budget: {
        kind: "group",
        total: 900000,
        members: [{ id: "anh", cap: 0 }, { id: "42" }],
      },
      interests: { anh: ["art"], "42": [] },
      ignored: "extra fields never override the context",
    });
    const parsed = parseRequestLine(line);
    if (!parsed.ok) throw new Error(parsed.error);
    const context = contextOf(parsed.request);
    expect(
      context.participants.map(({ alias, capVnd }) => [alias, capVnd]),
    ).toEqual([
      ["anh", 0],
      ["42", null],
    ]);
  });

  it("refuses a request whose interests miss a member", () => {
    const line = JSON.stringify({
      id: "x2",
      asOf: "2026-12-14",
      dates: ["2026-12-15"],
      hours: { from: "09:00", to: "20:00" },
      startingPoint: "p017",
      budget: { kind: "group", total: 1, members: [{ id: "m1" }] },
      interests: {},
    });
    expect(parseRequestLine(line).ok).toBe(false);
  });
});

describe("runRequests", () => {
  it("passes eval.mjs on the dev set with a cooperative model", async () => {
    await withTempDirAsync(async (outDir) => {
      const model = new FakeModel(Array(48).fill(cooperative));
      const summary = await runRequests({
        dataDir: publishedData,
        requestsPath: devRequests,
        outDir,
        model,
      });
      expect(summary).toMatchObject({ requests: 12, plans: 12, failed: [] });
      const plans = readJsonl<{ requestId: string; toolCalls: number }>(
        join(outDir, "plans.jsonl"),
      );
      const toolLog = readJsonl<{ requestId: string }>(
        join(outDir, "tool-log.jsonl"),
      );
      for (const plan of plans) {
        const lines = toolLog.filter(
          ({ requestId }) => requestId === plan.requestId,
        );
        expect(lines).toHaveLength(plan.toolCalls);
        expect(plan.toolCalls).toBeLessThanOrEqual(12);
      }
      const run = spawnSync(
        process.execPath,
        [
          evalScript,
          ...["--data", publishedData, "--requests", devRequests],
          ...["--plans", join(outDir, "plans.jsonl")],
          ...["--tools", join(outDir, "tool-log.jsonl")],
        ],
        { encoding: "utf8" },
      );
      expect(run.stdout + run.stderr).toContain("PASS");
      expect(run.status).toBe(0);
    });
  }, 60_000);
});

// A temporary directory for async work, removed once the work has ended.
async function withTempDirAsync(use: (dir: string) => Promise<void>) {
  const dir = mkdtempSync(join(tmpdir(), "agent-cli-"));
  try {
    await use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
