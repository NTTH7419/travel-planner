import { describe, expect, it } from "vitest";
import { validatePlanTool } from "../src/agent/tools/validate-plan.js";
import { parsePlan } from "../src/planning/plan.schema.js";
import { validatePlan } from "../src/planning/validator.js";
import { expectArgsLikeEval, session } from "./tool-session.js";

// A day the session's rules accept: 2026-12-15 from p014, 08:00 to 20:00.
const museum = {
  date: "2026-12-15",
  place: "p001",
  start: "09:00",
  end: "11:00",
  items: [{ item: "p001-m1" }],
};
const cafe = {
  date: "2026-12-15",
  place: "p127",
  start: "11:30",
  end: "12:30",
  items: [{ item: "p127-m1" }],
};

const check = (stops: unknown) => validatePlanTool({ stops }, session);

// What the validator itself says, for comparison.
function validatorSays(stops: unknown) {
  const parsed = parsePlan({ stops }, ["m1", "m2"]);
  if (!parsed.ok) throw new Error("bad test plan");
  const { context, catalog, forecast } = session;
  return validatePlan(parsed.stops, context, catalog, forecast);
}

describe("validate_plan", () => {
  it("checks its arguments like the eval", () => {
    expectArgsLikeEval("validate_plan", validatePlanTool, {
      good: [{ stops: [museum, cafe] }, { stops: [] }],
      bad: [
        {},
        { stops: {} },
        { stops: [{ ...museum, start: "9:00" }] },
        { stops: [{ ...museum, place: "" }] },
        {
          stops: [
            { ...museum, items: [{ item: "p001-m1", for: ["m1", "m1"] }] },
          ],
        },
        { stops: [museum], valid: true },
      ],
    });
  });

  it("finds nothing wrong with a good plan", () => {
    expect(check([museum, cafe])).toEqual({
      ok: true,
      value: { valid: true, violations: [] },
    });
  });

  it("reports what the validator reports", () => {
    // p001 closes at 17:30, and m2's cap of 200,000 binds everyone.
    const late = { ...museum, start: "17:00", end: "18:00" };
    const pricey = { ...cafe, items: [{ item: "p127-m1", qty: 4 }] };
    const stops = [late, pricey, { ...cafe, place: "p999" }];
    const expected = validatorSays(stops);
    const codes = expected.map(({ code }) => code);
    expect(codes).toEqual(
      expect.arrayContaining(["closed", "unknown-place", "over-member-cap"]),
    );
    expect(check(stops)).toEqual({
      ok: true,
      value: { valid: false, violations: expected },
    });
  });

  it("lists at most 20 violations and counts the rest", () => {
    const unknown = Array.from({ length: 30 }, (_, i) => ({
      ...museum,
      place: `x${i}`,
    }));
    const total = validatorSays(unknown).length;
    const answer = check(unknown) as {
      value: { valid: boolean; violations: unknown[]; more: number };
    };
    expect(answer.value.valid).toBe(false);
    expect(answer.value.violations).toHaveLength(20);
    expect(answer.value.more).toBe(total - 20);
  });

  it("keeps each detail short", () => {
    const answer = check([{ ...museum, place: "x".repeat(5000) }]) as {
      value: { violations: { detail: string }[] };
    };
    const [first] = answer.value.violations;
    expect(first!.detail.length).toBeLessThanOrEqual(121);
  });
});
