import { describe, expect, it } from "vitest";
import { z } from "zod";
import { checkArgs, nonEmptyText } from "../src/agent/tools/tool.js";

const args = z.strictObject({
  place: nonEmptyText,
  hour: z.int().max(23).default(9),
});

describe("checkArgs", () => {
  it("gives the parsed arguments with their defaults", () => {
    expect(checkArgs(args, { place: "p001" })).toEqual({
      ok: true,
      value: { place: "p001", hour: 9 },
    });
  });

  it("answers arguments that were not JSON", () => {
    expect(checkArgs(args, '{"place": "p001"')).toEqual({
      ok: false,
      error: "the arguments are not valid JSON",
    });
  });

  it("refuses an argument the tool does not list", () => {
    expect(checkArgs(args, { place: "p001", userId: 7 })).toEqual({
      ok: false,
      error: expect.stringContaining("userId"),
    });
  });

  it("names every argument that is wrong", () => {
    expect(checkArgs(args, { place: "", hour: 24 })).toEqual({
      ok: false,
      error: expect.stringMatching(/"place".*\n"hour"/),
    });
  });

  it("keeps the error small however much was sent", () => {
    const many = z.strictObject({ stops: z.array(z.int()) });
    const answer = checkArgs(many, { stops: Array(50).fill("x") });
    if (answer.ok) throw new Error("expected an error");
    const lines = answer.error.split("\n");
    expect(lines).toHaveLength(6);
    expect(lines.at(-1)).toBe("and 45 more");

    const longKey = checkArgs(args, { place: "p001", ["k".repeat(5000)]: 1 });
    if (longKey.ok) throw new Error("expected an error");
    expect(longKey.error.length).toBeLessThanOrEqual(121);
  });

  it("refuses arguments that are not an object", () => {
    for (const raw of [null, ["p001"], 7]) {
      expect(checkArgs(args, raw).ok).toBe(false);
    }
  });
});
