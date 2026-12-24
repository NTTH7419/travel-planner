// What happened to a request between opening it and saving its plan, in both
// modes. See docs/contract/schedules.md, section 3. A payload never holds a
// name, an email address, a place or a report's note.

import type { PlanV2Stop } from "./planning.model.js";

export interface PlanEvent {
  readonly type:
    "request-opened" | "save-refused" | "save-accepted" | "problem-reported";
  readonly runId: number | null; // null for a plan made by hand
  readonly planId: number | null; // null until an agent's plan exists
  readonly payload: Readonly<Record<string, unknown>>;
}

export interface StoredPlanEvent extends PlanEvent {
  readonly at: string;
  readonly level: "info" | "warn";
  readonly service: "api";
}

export function storedEvent(event: PlanEvent, at: string): StoredPlanEvent {
  const level = event.type === "save-refused" ? "warn" : "info";
  return { at, level, service: "api", ...event };
}

// How far apart two schedules are: one for each stop added, removed or moved
// in time, and one for each stop whose items differ. A net difference, not
// how often the user clicked.
export function countEdits(
  before: readonly PlanV2Stop[],
  after: readonly PlanV2Stop[],
): number {
  const left = [...before];
  const take = (matches: (stop: PlanV2Stop) => boolean) => {
    const index = left.findIndex(matches);
    return index === -1 ? undefined : left.splice(index, 1)[0];
  };
  let edits = 0;
  // Stops that kept their time first, so that removing one of two visits to
  // a place does not read as moving the other.
  const moved = after.filter((stop) => {
    const same = take((old) => samePlace(old, stop) && sameTime(old, stop));
    if (same && !sameItems(same, stop)) edits += 1;
    return !same;
  });
  for (const stop of moved) {
    const old = take((entry) => samePlace(entry, stop));
    edits += old && !sameItems(old, stop) ? 2 : 1;
  }
  return edits + left.length;
}

function samePlace(left: PlanV2Stop, right: PlanV2Stop): boolean {
  return left.placeId === right.placeId;
}

function sameTime(left: PlanV2Stop, right: PlanV2Stop): boolean {
  return left.startsAt === right.startsAt && left.endsAt === right.endsAt;
}

function sameItems(left: PlanV2Stop, right: PlanV2Stop): boolean {
  return itemsText(left) === itemsText(right);
}

function itemsText({ items }: PlanV2Stop): string {
  const lines = items.map(({ itemId, qty, forUserIds }) => {
    const recipients = [...forUserIds].sort((a, b) => a - b);
    return JSON.stringify([itemId, qty, recipients]);
  });
  return lines.sort().join();
}
