import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parsePlan, planLineSchema } from "../src/planning/plan.schema.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const group = ["m1", "m2"];

const stop = (changes: Record<string, unknown> = {}) => ({
  date: "2026-12-14",
  place: "p001",
  start: "09:00",
  end: "10:00",
  items: [{ item: "p001-m1" }],
  ...changes,
});
const line = (changes: Record<string, unknown>) => stop({ items: [changes] });

// Each case is checked by our schema and by the published eval.mjs.
const CASES: [name: string, stops: unknown, valid: boolean][] = [
  ["a plain stop", [stop()], true],
  ["no stops", [], true],
  ["no items", [stop({ items: [] })], true],
  ["an end at 24:00", [stop({ start: "23:00", end: "24:00" })], true],
  ["a leap day", [stop({ date: "2028-02-29" })], true],
  [
    "a quantity and a recipient",
    [line({ item: "x", qty: 2, for: ["m2"] })],
    true,
  ],
  ["more than 20 stops", Array.from({ length: 21 }, () => stop()), true],
  [
    "a price written by the model",
    [{ ...stop(), cost: 5, items: [{ item: "x", priceVnd: 1 }] }],
    true,
  ],
  ["stops that are not a list", { 0: stop() }, false],
  ["a stop that is null", [null], false],
  ["a stop that is a list", [[]], false],
  ["a date that does not exist", [stop({ date: "2026-02-31" })], false],
  ["a leap day in a common year", [stop({ date: "2026-02-29" })], false],
  ["a date and time together", [stop({ date: "2026-12-14T00:00" })], false],
  ["a short hour", [stop({ start: "9:00" })], false],
  ["9am", [stop({ start: "9am" })], false],
  ["an opening-hour value as a time", [stop({ end: "25:00" })], false],
  ["minute 60", [stop({ end: "10:60" })], false],
  ["an end equal to the start", [stop({ end: "09:00" })], false],
  ["an end before the start", [stop({ end: "08:00" })], false],
  ["a numeric place", [stop({ place: 1 })], false],
  ["an empty place", [stop({ place: "" })], false],
  ["missing items", [stop({ items: undefined })], false],
  ["an item that is a string", [stop({ items: ["p001-m1"] })], false],
  ["an empty item id", [line({ item: "" })], false],
  ["quantity 0", [line({ item: "x", qty: 0 })], false],
  ["quantity 1.5", [line({ item: "x", qty: 1.5 })], false],
  ["a quantity in quotes", [line({ item: "x", qty: "2" })], false],
  ["a null quantity", [line({ item: "x", qty: null })], false],
  ["an unsafe quantity", [line({ item: "x", qty: 2 ** 53 })], false],
  ["no recipients", [line({ item: "x", for: [] })], false],
  ["a repeated recipient", [line({ item: "x", for: ["m1", "m1"] })], false],
  ["an unknown recipient", [line({ item: "x", for: ["m3"] })], false],
  ["a numeric recipient", [line({ item: "x", for: [1] })], false],
  ["a null recipient list", [line({ item: "x", for: null })], false],
];

describe("plan schema", () => {
  it.each(CASES)("reads %s", (_name, stops, valid) => {
    expect(parsePlan({ stops }, group).ok).toBe(valid);
  });

  it("agrees with the published eval.mjs on every case", () => {
    const directory = mkdtempSync(join(tmpdir(), "travel-schema-test-"));
    try {
      const write = (name: string, lines: unknown[]) => {
        const path = join(directory, name);
        writeFileSync(path, lines.map((x) => JSON.stringify(x)).join("\n"));
        return path;
      };
      const requests = write(
        "requests.jsonl",
        CASES.map((_, index) => ({
          id: `c${index}`,
          asOf: "2026-12-14",
          dates: ["2026-12-14"],
          hours: { from: "08:00", to: "18:00" },
          startingPoint: "p001",
          budget: {
            kind: "group",
            total: 1_000_000,
            members: group.map((id) => ({ id })),
          },
          interests: { m1: [], m2: [] },
        })),
      );
      const plans = write(
        "plans.jsonl",
        CASES.map(([, stops], index) => ({
          requestId: `c${index}`,
          stops,
          perPersonCost: { m1: 0, m2: 0 },
          toolCalls: 0,
          seconds: 1,
        })),
      );
      const report = join(directory, "report.json");
      const run = spawnSync(
        process.execPath,
        [
          join(root, "data/travel-eval/eval.mjs"),
          ...["--data", join(root, "data")],
          ...["--requests", requests, "--plans", plans, "--json", report],
        ],
        { encoding: "utf8" },
      );
      expect(run.status, run.stderr).toBe(1);
      const { violations } = JSON.parse(readFileSync(report, "utf8")) as {
        violations: { request: string; rule: string }[];
      };
      const refused = new Set(
        violations
          .filter((entry) => entry.rule === "SCHEMA")
          .map((entry) => entry.request),
      );
      for (const [index, [name, , valid]] of CASES.entries())
        expect(!refused.has(`c${index}`), name).toBe(valid);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });

  it("fills in the defaults and keeps the order of the stops", () => {
    const later = stop({ start: "15:00", end: "16:00" });
    const result = parsePlan({ stops: [later, stop()] }, group);
    expect(result).toEqual({
      ok: true,
      stops: [
        {
          date: "2026-12-14",
          place: "p001",
          start: "15:00",
          end: "16:00",
          items: [{ item: "p001-m1", qty: 1, for: ["m1", "m2"] }],
        },
        expect.objectContaining({ start: "09:00" }),
      ],
    });
  });

  it("drops every price and total the model writes", () => {
    const result = parsePlan(
      {
        stops: [
          { ...stop(), cost: 1, items: [{ item: "p001-m1", priceVnd: 1 }] },
        ],
        totalVnd: 1,
        perPersonCost: { m1: 1 },
      },
      group,
    );
    expect(result.ok).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/cost|priceVnd|totalVnd/i);
  });

  it("points at every broken field", () => {
    const result = parsePlan(
      {
        stops: [
          stop(),
          stop({ start: "9am", items: [{ item: "x", for: ["m1", "m9"] }] }),
          stop({ end: "08:00" }),
        ],
      },
      group,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((error) => error.pointer).sort()).toEqual([
      "/stops/1/items/0/for/1",
      "/stops/1/start",
      "/stops/2/end",
    ]);
  });

  it("reports a plan that is not an object at the root", () => {
    for (const value of [null, "{}", [], 1]) {
      const result = parsePlan(value, group);
      expect(result.ok ? [] : result.errors.map((e) => e.pointer)).toEqual([
        "",
      ]);
    }
  });

  it("accepts the published example as a line of plans.jsonl", () => {
    const example: unknown = JSON.parse(
      readFileSync(
        join(root, "data/travel-eval/fixtures/example/plan.jsonl"),
        "utf8",
      ),
    );
    const schema = planLineSchema(["me"]);
    expect(schema.safeParse(example).error).toBeUndefined();
    for (const perPersonCost of [{ me: -1 }, {}, { me: 0, m1: 0 }]) {
      const changed = { ...(example as object), perPersonCost };
      expect(schema.safeParse(changed).success).toBe(false);
    }
  });
});
