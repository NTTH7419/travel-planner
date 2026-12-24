// countEdits, from docs/contract/schedules.md section 3.

import { describe, expect, it } from "vitest";
import { countEdits } from "../src/plans/plan-events.js";
import type { PlanV2Stop } from "../src/plans/planning.model.js";

const line = (itemId: string, qty = 1, forUserIds = [1, 2]) => ({
  itemId,
  qty,
  forUserIds,
  priceVnd: 10_000,
});
const stop = (
  placeId: string,
  hour: string,
  items = [line(`${placeId}-m1`)],
): PlanV2Stop => ({
  placeId,
  startsAt: `2026-12-15T${hour}:00:00.000Z`,
  endsAt: `2026-12-15T${hour}:45:00.000Z`,
  items,
});
const A = stop("p001", "02");
const B = stop("p002", "04");

describe("countEdits", () => {
  it("is 0 for the same schedule, whatever the order of its lists", () => {
    const wide = stop("p001", "02", [line("a"), line("b", 1, [2, 1])]);
    const same = stop("p001", "02", [line("b", 1, [1, 2]), line("a")]);

    expect(countEdits([A, B], [B, A])).toBe(0);
    expect(countEdits([wide], [same])).toBe(0);
  });

  it("counts one for a stop added, removed, moved or with other items", () => {
    expect(countEdits([A], [A, B])).toBe(1);
    expect(countEdits([A, B], [A])).toBe(1);
    expect(countEdits([A], [stop("p001", "03")])).toBe(1);
    expect(countEdits([A], [stop("p001", "02", [line("p001-m1", 2)])])).toBe(1);
  });

  it("counts two when a stop is both moved and has other items", () => {
    expect(countEdits([A], [stop("p001", "03", [line("p001-m2")])])).toBe(2);
  });

  it("counts a place swapped for another as one removed and one added", () => {
    expect(countEdits([A], [stop("p002", "02")])).toBe(2);
  });

  it("matches two visits to one place one by one", () => {
    const later = stop("p001", "08");

    expect(countEdits([A, later], [A, later])).toBe(0);
    expect(countEdits([A, later], [A])).toBe(1);
    expect(countEdits([A, later], [later])).toBe(1);
  });

  it("ignores prices, which the server sets", () => {
    const dearer = { ...line("p001-m1"), priceVnd: 99_000 };

    expect(countEdits([A], [stop("p001", "02", [dearer])])).toBe(0);
  });
});
