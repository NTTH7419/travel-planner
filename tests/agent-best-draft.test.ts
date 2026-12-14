import { describe, expect, it } from "vitest";
import { bestDraft, type CheckedDraft } from "../src/agent/best-draft.js";
import type { Violation } from "../src/planning/validator.js";

// A draft named by its first stop's place, with `count` violations.
function draft(name: string, count: number): CheckedDraft {
  const violation: Violation = {
    pointer: "/stops/0",
    code: "closed",
    detail: "closed",
  };
  const stop = {
    date: "2026-12-14",
    place: name,
    start: "09:00",
    end: "10:00",
    items: [],
  };
  return { stops: [stop], violations: Array(count).fill(violation) };
}

const nameOf = (best: CheckedDraft | null) => best?.stops[0]?.place ?? null;

describe("bestDraft", () => {
  it("keeps the draft with the fewest violations", () => {
    const drafts = [draft("first", 3), draft("repaired", 1), draft("worse", 2)];
    expect(nameOf(bestDraft(drafts))).toBe("repaired");
  });

  it("keeps the later draft on a tie", () => {
    const drafts = [draft("first", 1), draft("second", 1)];
    expect(nameOf(bestDraft(drafts))).toBe("second");
  });

  it("keeps a draft with no violations", () => {
    expect(nameOf(bestDraft([draft("only", 0)]))).toBe("only");
  });

  it("has nothing to keep when no draft was made", () => {
    expect(bestDraft([])).toBeNull();
  });
});
