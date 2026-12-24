// Works out docs/manual-vs-agent.md from the plan events of
// docs/contract/schedules.md, section 3. Nobody types a time by hand.

import type { StoredPlanEvent } from "../plans/plan-events.js";

export interface ModeTime {
  readonly seconds: number; // request opened to the first accepted Save
  readonly refusedSaves: number;
  readonly violations: number; // over every refused Save before it
  readonly edits: number; // net difference, see the contract
}

// A run opens before its plan exists, so that line names only the run.
export function eventsOfPlan(
  planId: number,
  events: readonly StoredPlanEvent[],
): StoredPlanEvent[] {
  const own = events.filter((event) => event.planId === planId);
  const runId = own.find((event) => event.runId !== null)?.runId;
  return events.filter(
    (event) =>
      event.planId === planId ||
      (event.planId === null && runId !== undefined && event.runId === runId),
  );
}

// Takes the events of one plan, in the order the server returned them.
export function timeOf(
  mode: "agent" | "manual",
  events: readonly StoredPlanEvent[],
): ModeTime {
  const opened = events.find(({ type }) => type === "request-opened");
  const saved = events.findIndex(({ type }) => type === "save-accepted");
  const accepted = events[saved];
  if (!opened) throw new Error("No request-opened event");
  if (!accepted) throw new Error("No save-accepted event");
  if (opened.payload.mode !== mode)
    throw new Error(`Expected a plan of mode ${mode}`);
  const refused = events
    .slice(0, saved)
    .filter(({ type }) => type === "save-refused");
  return {
    seconds: (Date.parse(accepted.at) - Date.parse(opened.at)) / 1000,
    refusedSaves: refused.length,
    violations: refused.reduce(
      (sum, { payload }) => sum + (payload.codes as unknown[]).length,
      0,
    ),
    edits: Number(accepted.payload.edits),
  };
}

export function median(values: readonly number[]): number {
  if (values.length === 0) throw new Error("No values");
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
