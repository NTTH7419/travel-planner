import { describe, expect, it } from "vitest";
import { getMenu } from "../src/agent/tools/get-menu.js";
import { expectArgsLikeEval, session } from "./tool-session.js";

describe("get_menu", () => {
  it("checks its arguments like the eval", () => {
    expectArgsLikeEval("get_menu", getMenu, {
      good: [{ place: "p001" }],
      bad: [{}, { place: "" }, { place: 1 }, { place: "p001", groupId: 2 }],
    });
  });

  it("gives the whole menu with unit prices", () => {
    expect(getMenu({ place: "p001" }, session)).toEqual({
      ok: true,
      value: {
        place: "p001",
        items: [
          {
            id: "p001-m1",
            name: "Vé thông thường (người lớn)",
            kind: "ticket",
            priceVnd: 60000,
          },
          {
            id: "p001-m2",
            name: "Vé giảm 50% (người cao tuổi, đối tượng chính sách)",
            kind: "ticket",
            priceVnd: 30000,
          },
          {
            id: "p001-m3",
            name: "Vé trẻ em, học sinh, sinh viên (miễn phí, xuất trình giấy tờ)",
            kind: "ticket",
            priceVnd: 0,
          },
        ],
      },
    });
  });

  it("never sends a long id back to the model", () => {
    const answer = getMenu({ place: "x".repeat(5000) }, session);
    expect(answer).toEqual({
      ok: false,
      error: '"place" is not a known place',
    });
  });

  it("refuses a place that does not exist", () => {
    expect(getMenu({ place: "p999" }, session)).toEqual({
      ok: false,
      error: '"place" is not a known place',
    });
  });
});
