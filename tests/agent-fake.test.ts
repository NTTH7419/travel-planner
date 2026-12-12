import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  FAKE_CONFIRMED_PROPOSAL,
  FAKE_CONTEXT,
  FAKE_DRAFT,
  FAKE_PROPOSAL,
} from "../src/agent/agent.fake.js";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { isCandidate } from "../src/places/catalog.model.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { parsePlan } from "../src/planning/plan.schema.js";

const data = fileURLToPath(new URL("../data/", import.meta.url));
const requests = join(data, "travel-eval/dev-set/requests.jsonl");
const aliases = FAKE_CONTEXT.participants.map(({ alias }) => alias);

// The fakes stand in for the agent, so they must not teach the screens a shape
// or a schedule that the real agent could never return.
describe("fake agent data", () => {
  it("describes the published request d03", () => {
    const d03 = readFileSync(requests, "utf8")
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => JSON.parse(line) as Record<string, unknown>)
      .find((request) => request.id === "d03");
    const [day] = FAKE_CONTEXT.days;
    expect(d03).toEqual({
      id: "d03",
      asOf: FAKE_CONTEXT.asOf,
      dates: [day!.date],
      hours: { from: day!.startTime, to: day!.endTime },
      startingPoint: day!.startPlaceId,
      budget: {
        kind: "group",
        total: 900_000,
        members: FAKE_CONTEXT.participants.map(({ alias, capVnd }) =>
          capVnd === null ? { id: alias } : { id: alias, cap: capVnd },
        ),
      },
      interests: Object.fromEntries(
        FAKE_CONTEXT.participants.map((member) => [
          member.alias,
          member.interests,
        ]),
      ),
    });
  });

  it("proposes 8 to 12 different candidates, scored for every member", () => {
    const store = new CatalogStore(loadCatalogFiles(data));
    const { places } = FAKE_PROPOSAL;
    expect(places.length).toBeGreaterThanOrEqual(8);
    expect(places.length).toBeLessThanOrEqual(12);
    expect(new Set(places.map((entry) => entry.placeId)).size).toBe(
      places.length,
    );
    for (const { placeId, scores, selection } of places) {
      expect(
        isCandidate(store.place(placeId), store.menuForPlace(placeId)),
        placeId,
      ).toBe(true);
      expect(scores.map((entry) => entry.alias)).toEqual(aliases);
      expect(selection).toBe("keep");
    }
  });

  it("keeps the pinned place in the draft and the removed one out", () => {
    const visited = FAKE_DRAFT.stops.map((stop) => stop.place);
    const chosen = (selection: string) =>
      FAKE_CONFIRMED_PROPOSAL.places
        .filter((entry) => entry.selection === selection)
        .map((entry) => entry.placeId);
    expect(chosen("pin")).toEqual(["p063"]);
    expect(chosen("remove")).toEqual(["p054"]);
    expect(visited).toEqual(expect.arrayContaining(chosen("pin")));
    for (const placeId of visited)
      expect([...chosen("keep"), ...chosen("pin")]).toContain(placeId);
  });

  it("has a draft that the plan schema reads unchanged", () => {
    expect(parsePlan({ stops: FAKE_DRAFT.stops }, aliases)).toEqual({
      ok: true,
      stops: FAKE_DRAFT.stops,
    });
  });

  it("has a draft and costs that the published eval.mjs accepts", () => {
    const directory = mkdtempSync(join(tmpdir(), "travel-fake-test-"));
    try {
      const plans = join(directory, "plans.jsonl");
      const report = join(directory, "report.json");
      const { counters, cost, stops } = FAKE_DRAFT;
      writeFileSync(
        plans,
        JSON.stringify({
          requestId: "d03",
          stops,
          perPersonCost: cost.perPersonCost,
          toolCalls: counters.toolCalls,
          seconds: counters.activeMs / 1000,
        }),
      );
      const run = spawnSync(
        process.execPath,
        [
          join(data, "travel-eval/eval.mjs"),
          ...["--data", data, "--requests", requests],
          ...["--plans", plans, "--json", report],
        ],
        { encoding: "utf8" },
      );
      // 1, not 0: the other requests have no plan and there is no tool log.
      expect(run.status, run.stderr).toBe(1);
      const { violations } = JSON.parse(readFileSync(report, "utf8")) as {
        violations: { request: string }[];
      };
      expect(violations.filter(({ request }) => request === "d03")).toEqual([]);
      expect(cost.totalVnd).toBe(
        Object.values(cost.perPersonCost).reduce((sum, vnd) => sum + vnd, 0),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
