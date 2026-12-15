import { describe, expect, it } from "vitest";
import { fitBlocks } from "../src/agent/day-frame.js";

const HOURS = { date: "2026-12-15", startTime: "09:00", endTime: "20:00" };

function fitted(start: string, end: string) {
  const blocks = [{ start, end, activity: "Visit" }];
  const [block] = fitBlocks(blocks, HOURS);
  if (!block) return null;
  return `${block.start}-${block.end}`;
}

describe("fitBlocks", () => {
  it("keeps a block inside the hours as it is", () => {
    expect(fitted("09:00", "20:00")).toBe("09:00-20:00");
    expect(fitted("11:30", "13:00")).toBe("11:30-13:00");
  });

  it("cuts a block of 2 hours or less when half of it is inside", () => {
    expect(fitted("19:00", "21:00")).toBe("19:00-20:00");
    expect(fitted("08:00", "10:00")).toBe("09:00-10:00");
  });

  it("drops a block of 2 hours or less when less than half is inside", () => {
    expect(fitted("19:30", "21:30")).toBeNull();
  });

  it("cuts a longer block when three quarters of it is inside", () => {
    expect(fitted("08:30", "11:30")).toBe("09:00-11:30");
    expect(fitted("08:00", "12:00")).toBe("09:00-12:00");
  });

  it("drops a longer block when less than three quarters is inside", () => {
    expect(fitted("07:30", "11:30")).toBeNull();
    expect(fitted("06:00", "09:30")).toBeNull();
  });

  it("drops a block entirely outside the hours", () => {
    expect(fitted("06:00", "08:00")).toBeNull();
    expect(fitted("20:00", "22:00")).toBeNull();
  });
});
