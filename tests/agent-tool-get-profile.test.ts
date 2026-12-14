import { describe, expect, it } from "vitest";
import { getProfile } from "../src/agent/tools/get-profile.js";
import { expectArgsLikeEval, session } from "./tool-session.js";

describe("get_profile", () => {
  it("checks its arguments like the eval", () => {
    expectArgsLikeEval("get_profile", getProfile, {
      good: [{ member: "m1" }, { member: "m2" }],
      bad: [
        {},
        { member: "" },
        { member: 1 },
        { member: "m1", userId: 7 },
        { member: "m1", memberId: "m1" },
        '{"member": "m1"',
        null,
      ],
    });
  });

  it("gives only interests and visited places", () => {
    expect(getProfile({ member: "m1" }, session)).toEqual({
      ok: true,
      value: { interests: ["history", "culture"], visitedPlaces: ["p001"] },
    });
  });

  it("refuses a member who is not in this run", () => {
    for (const member of ["m9", "M1", "me", " m1"]) {
      expect(getProfile({ member }, session)).toEqual({
        ok: false,
        error: expect.stringContaining(`"${member}"`),
      });
    }
  });
});
