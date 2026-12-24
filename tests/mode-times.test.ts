// The times of docs/manual-vs-agent.md, from the events that section 3 of
// docs/contract/schedules.md describes.

import { describe, expect, it } from "vitest";
import {
  eventsOfPlan,
  median,
  timeOf,
} from "../src/observability/mode-times.js";
import type { PlanEvent, StoredPlanEvent } from "../src/plans/plan-events.js";

function event(
  second: number,
  type: PlanEvent["type"],
  payload: Record<string, unknown>,
  ids: { planId: number | null; runId: number | null },
): StoredPlanEvent {
  const at = new Date(Date.UTC(2026, 11, 24, 12, 0, second)).toISOString();
  return { at, level: "info", service: "api", type, payload, ...ids };
}

const mine = { planId: 7, runId: null };
const opened = event(0, "request-opened", { mode: "manual" }, mine);
const saved = (second: number, edits: number) =>
  event(second, "save-accepted", { mode: "manual", edits }, mine);
const refused = (second: number, codes: string[]) =>
  event(second, "save-refused", { mode: "manual", codes }, mine);

describe("timeOf", () => {
  it("runs from opening the request to the first accepted Save", () => {
    expect(timeOf("manual", [opened, saved(90, 4), saved(200, 1)])).toEqual({
      seconds: 90,
      refusedSaves: 0,
      violations: 0,
      edits: 4,
    });
  });

  it("adds up the violations of refused Saves before the first Save", () => {
    const events = [
      opened,
      refused(30, ["CLOSED", "TRAVEL"]),
      refused(40, ["TRAVEL"]),
      saved(60, 3),
      refused(70, ["CLOSED"]),
    ];
    expect(timeOf("manual", events)).toMatchObject({
      seconds: 60,
      refusedSaves: 2,
      violations: 3,
    });
  });

  it("refuses a plan without an opening, without a Save or of the other mode", () => {
    expect(() => timeOf("manual", [saved(5, 1)])).toThrow("request-opened");
    expect(() => timeOf("manual", [opened])).toThrow("save-accepted");
    expect(() => timeOf("agent", [opened, saved(5, 1)])).toThrow("agent");
  });
});

it("finds an agent plan's opening through its run", () => {
  const run = event(
    0,
    "request-opened",
    { mode: "agent" },
    { planId: null, runId: 3 },
  );
  const other = event(
    1,
    "request-opened",
    { mode: "agent" },
    { planId: null, runId: 4 },
  );
  const save = event(
    9,
    "save-accepted",
    { mode: "agent", edits: 0 },
    { planId: 8, runId: 3 },
  );
  const all = [run, other, opened, save];
  expect(eventsOfPlan(8, all)).toEqual([run, save]);
  expect(eventsOfPlan(7, all)).toEqual([opened]);
});

it("takes the mean of the middle two for an even count", () => {
  expect(median([3, 1, 2])).toBe(2);
  expect(median([4, 1, 3, 2])).toBe(2.5);
  expect(() => median([])).toThrow();
});
