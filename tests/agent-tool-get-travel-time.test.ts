import { describe, expect, it } from "vitest";
import { getTravelTime } from "../src/agent/tools/get-travel-time.js";
import { expectArgsLikeEval, session } from "./tool-session.js";

describe("get_travel_time", () => {
  it("checks its arguments like the eval", () => {
    expectArgsLikeEval("get_travel_time", getTravelTime, {
      good: [{ from: "p001", to: "p002" }],
      bad: [
        { from: "p001" },
        { to: "p002" },
        { from: "p001", to: "" },
        { from: "p001", to: ["p002"] },
        { from: "p001", to: "p002", mode: "car" },
      ],
    });
  });

  it("reads the matrix in the direction asked", () => {
    expect(getTravelTime({ from: "p001", to: "p002" }, session)).toEqual({
      ok: true,
      value: { from: "p001", to: "p002", minutes: 8, distanceM: 2389 },
    });
    expect(getTravelTime({ from: "p002", to: "p001" }, session)).toMatchObject({
      ok: true,
      value: { minutes: 9 },
    });
  });

  it("names every argument that is not a place", () => {
    expect(getTravelTime({ from: "p999", to: "p002" }, session)).toEqual({
      ok: false,
      error: '"from" is not a known place',
    });
    expect(getTravelTime({ from: "p001", to: "x" }, session)).toEqual({
      ok: false,
      error: '"to" is not a known place',
    });
    expect(getTravelTime({ from: "a", to: "b" }, session)).toEqual({
      ok: false,
      error: '"from" and "to" are not known places',
    });
  });
});
