import { describe, expect, it } from "vitest";
import { computeCostTool } from "../src/agent/tools/compute-cost.js";
import { expectArgsLikeEval, session } from "./tool-session.js";

const museum = {
  date: "2026-12-15",
  place: "p001",
  start: "09:00",
  end: "11:00",
  items: [{ item: "p001-m1" }], // 60,000 each, for everyone
};
const cafe = {
  date: "2026-12-15",
  place: "p127",
  start: "11:30",
  end: "12:30",
  items: [
    { item: "p127-m1", qty: 2, for: ["m1"] }, // 45,000 × 2
    { item: "p127-m2", for: ["m2"] }, // 60,000
  ],
};

const cost = (stops: unknown) => computeCostTool({ stops }, session);

describe("compute_cost", () => {
  it("checks its arguments like the eval", () => {
    expectArgsLikeEval("compute_cost", computeCostTool, {
      good: [{ stops: [museum, cafe] }, { stops: [] }],
      bad: [
        {},
        { stops: "p001" },
        { stops: [{ ...museum, end: "09:00" }] },
        { stops: [{ ...museum, date: "2026-12-32" }] },
        { stops: [{ ...museum, items: [{ item: "p001-m1", qty: 0 }] }] },
        { stops: [{ ...museum, items: [{ item: "p001-m1", for: [] }] }] },
        { stops: [museum], totalVnd: 0 },
        { stops: [museum], perPersonCost: { m1: 0, m2: 0 } },
      ],
    });
  });

  it("charges each recipient price × qty", () => {
    expect(cost([museum, cafe])).toEqual({
      ok: true,
      value: {
        perPersonCost: { m1: 60_000 + 90_000, m2: 60_000 + 60_000 },
        totalVnd: 270_000,
      },
    });
  });

  it("costs nothing for no stops", () => {
    expect(cost([])).toEqual({
      ok: true,
      value: { perPersonCost: { m1: 0, m2: 0 }, totalVnd: 0 },
    });
  });

  it("never gives a partial total", () => {
    const answer = cost([museum, { ...cafe, items: [{ item: "p127-m99" }] }]);
    expect(answer).toEqual({
      ok: false,
      error: "/stops/1/items/0: p127 has no menu item p127-m99.",
    });
    expect(JSON.stringify(cost([{ ...museum, place: "p999" }]))).not.toContain(
      "totalVnd",
    );
  });

  it("refuses a recipient who is not in this run", () => {
    const stranger = { ...museum, items: [{ item: "p001-m1", for: ["m9"] }] };
    expect(cost([stranger]).ok).toBe(false);
  });

  it("keeps the error small however long the ids are", () => {
    const long = { ...museum, place: "x".repeat(5000) };
    const answer = cost(Array(50).fill(long));
    if (answer.ok) throw new Error("expected an error");
    expect(answer.error.length).toBeLessThan(800);
    expect(answer.error).toMatch(/and 45 more$/);
  });
});
