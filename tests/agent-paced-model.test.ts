// The paced model keeps calls a gap apart, waits inside the run so the wait
// is counted, and stops waiting when the deadline aborts. No network.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { runRequests } from "../src/agent/cli/run-requests.js";
import type { ModelRequest } from "../src/agent/model.js";
import { PacedModel, type Timer } from "../src/agent/paced-model.js";
import { SCORING_SYSTEM_PROMPT } from "../src/agent/prompts.js";
import { publishedData } from "./eval-runner.js";
import { FakeModel } from "./fake-model.js";

const REQUEST: ModelRequest = { systemPrompt: "rules", userPrompt: "{}" };

// A clock that only moves when the code under test sleeps, or when the test
// moves it. Every sleep is recorded, with the time it wakes up at.
class FakeTimer implements Timer {
  time = 0;
  readonly sleeps: number[] = [];
  readonly wakeUps: number[] = [];

  now(): number {
    return this.time;
  }

  sleep(ms: number, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return Promise.reject(new Error("aborted"));
    this.sleeps.push(ms);
    this.wakeUps.push(this.time + ms);
    this.time += ms;
    return Promise.resolve();
  }
}

function answers(count: number): string[] {
  return Array.from({ length: count }, (_, index) => `answer ${index}`);
}

function signal(): AbortSignal {
  return new AbortController().signal;
}

describe("PacedModel", () => {
  it("sends the first call at once and keeps the model's name", async () => {
    const timer = new FakeTimer();
    const inner = new FakeModel(answers(1));
    const model = new PacedModel(inner, 4_500, timer);

    const answer = await model.complete(REQUEST, signal());

    expect(answer).toBe("answer 0");
    expect(timer.sleeps).toEqual([]);
    expect(model.name).toBe("fake-model");
    expect(inner.requests).toEqual([REQUEST]);
  });

  it("waits out the rest of the gap before the next call", async () => {
    const timer = new FakeTimer();
    const model = new PacedModel(new FakeModel(answers(2)), 4_500, timer);

    await model.complete(REQUEST, signal());
    timer.time += 1_000; // the model answered in one second
    await model.complete(REQUEST, signal());

    expect(timer.sleeps).toEqual([3_500]);
  });

  it("does not wait when the gap has already passed", async () => {
    const timer = new FakeTimer();
    const model = new PacedModel(new FakeModel(answers(2)), 4_500, timer);

    await model.complete(REQUEST, signal());
    timer.time += 6_000;
    await model.complete(REQUEST, signal());

    expect(timer.sleeps).toEqual([]);
  });

  it("spaces calls made together one gap apart", async () => {
    const timer = new FakeTimer();
    const model = new PacedModel(new FakeModel(answers(3)), 4_500, timer);

    // Started together, before any of them has waited.
    const first = model.complete(REQUEST, signal());
    const second = model.complete(REQUEST, signal());
    const third = model.complete(REQUEST, signal());
    await Promise.all([first, second, third]);

    // The first leaves at 0, the others wake at one and two gaps.
    expect(timer.wakeUps).toEqual([4_500, 9_000]);
  });

  it("never calls the model when the deadline aborts the wait", async () => {
    const timer = new FakeTimer();
    const inner = new FakeModel(answers(2));
    const model = new PacedModel(inner, 4_500, timer);
    await model.complete(REQUEST, signal());
    const deadline = new AbortController();
    deadline.abort();

    const late = model.complete(REQUEST, deadline.signal);

    await expect(late).rejects.toThrow("aborted");
    expect(inner.requests).toHaveLength(1);
  });
});

interface PromptData {
  days: { date: string; from: string; to: string }[];
  members?: { alias: string }[];
  places: { id: string }[];
}

// Answers both prompts like a cooperative model, as in agent-cli.test.ts.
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

describe("the agent command with a paced model", () => {
  it("counts the waits in seconds, so the plans add up to the wall clock", async () => {
    const gapMs = 150;
    const devRequests = join(
      publishedData,
      "travel-eval/dev-set/requests.jsonl",
    );
    const firstThree = readFileSync(devRequests, "utf8")
      .split("\n")
      .slice(0, 3)
      .join("\n");
    const dir = mkdtempSync(join(tmpdir(), "paced-run-"));
    const requestsPath = join(dir, "requests.jsonl");
    writeFileSync(requestsPath, `${firstThree}\n`);
    const fake = new FakeModel(Array(20).fill(cooperative));
    const model = new PacedModel(fake, gapMs);
    try {
      const started = performance.now();
      const summary = await runRequests({
        dataDir: publishedData,
        requestsPath,
        outDir: join(dir, "out"),
        model,
      });
      const wallSeconds = (performance.now() - started) / 1000;

      expect(summary.plans).toBe(3);
      const plansText = readFileSync(join(dir, "out/plans.jsonl"), "utf8");
      const plans = plansText
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as { seconds: number });
      const counted = plans.reduce((sum, plan) => sum + plan.seconds, 0);
      // Every call after the first waited one gap.
      const waited = ((fake.requests.length - 1) * gapMs) / 1000;
      expect(counted).toBeGreaterThanOrEqual(waited * 0.9);
      // The markers accept the plans' seconds within 20% of their clock.
      expect(counted).toBeGreaterThan(wallSeconds * 0.8);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
