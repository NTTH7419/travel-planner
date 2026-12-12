import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { computeCost } from "../src/planning/cost.js";
import { parsePlan, type PlanStop } from "../src/planning/plan.schema.js";
import type { TripContext } from "../src/trips/trip.context.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const data = join(root, "data");
const catalog = new CatalogStore(loadCatalogFiles(data));

// Prices from the published menu: p001-m1 60,000, p001-m2 30,000,
// p001-m3 0, p002-m1 60,000. p001 has ticket_price_vnd 60,000 as well.
const group: TripContext = {
  asOf: "2026-12-14",
  days: [
    {
      date: "2026-12-14",
      startTime: "08:00",
      endTime: "18:00",
      startPlaceId: "p001",
    },
  ],
  participants: ["m1", "m2", "m3"].map((alias) => ({
    alias,
    capVnd: null,
    interests: [],
    visitedPlaceIds: [],
  })),
  budget: { mode: "group", totalBudgetVnd: 10_000_000 },
};
const aliases = group.participants.map(({ alias }) => alias);

const stop = (place: string, items: unknown[], start = "09:00") => ({
  date: "2026-12-14",
  place,
  start,
  end: `${String(Number(start.slice(0, 2)) + 1).padStart(2, "0")}:00`,
  items,
});

// Goes through the plan schema, so defaults are filled in as in a real run.
function stops(...raw: unknown[]): PlanStop[] {
  const result = parsePlan({ stops: raw }, aliases);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.stops;
}

function costOf(plan: PlanStop[]) {
  const result = computeCost(plan, group, catalog);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.cost;
}

// Each case has a hand-worked expected cost, and is also scored by eval.mjs.
const CASES: [name: string, plan: PlanStop[], perPerson: number[]][] = [
  [
    "one line with no recipients charges every member",
    stops(stop("p001", [{ item: "p001-m1" }])),
    [60_000, 60_000, 60_000],
  ],
  [
    "the quantity is per recipient",
    stops(stop("p001", [{ item: "p001-m1", qty: 2, for: ["m2"] }])),
    [0, 120_000, 0],
  ],
  [
    "a multi-recipient line is charged to each recipient",
    stops(stop("p001", [{ item: "p001-m2", qty: 3, for: ["m1", "m3"] }])),
    [90_000, 0, 90_000],
  ],
  [
    "repeated lines are charged repeatedly",
    stops(stop("p001", [{ item: "p001-m1" }, { item: "p001-m1" }])),
    [120_000, 120_000, 120_000],
  ],
  [
    "free entry costs nothing and the ticket price is never added",
    stops(stop("p001", [{ item: "p001-m3" }])),
    [0, 0, 0],
  ],
  [
    "costs add up across stops",
    stops(
      stop("p001", [{ item: "p001-m1", for: ["m1"] }]),
      stop("p002", [{ item: "p002-m1" }], "12:00"),
    ),
    [120_000, 60_000, 60_000],
  ],
  ["an empty schedule costs nothing", stops(), [0, 0, 0]],
];

describe("computeCost", () => {
  it.each(CASES)("%s", (_name, plan, perPerson) => {
    const cost = costOf(plan);
    expect(cost.perPersonCost).toEqual(
      Object.fromEntries(aliases.map((alias, i) => [alias, perPerson[i]])),
    );
    expect(cost.totalVnd).toBe(perPerson.reduce((sum, x) => sum + x, 0));
  });

  it("gives the contract's example: 60,000 each and 180,000 in total", () => {
    expect(costOf(stops(stop("p001", [{ item: "p001-m1" }])))).toEqual({
      perPersonCost: { m1: 60_000, m2: 60_000, m3: 60_000 },
      totalVnd: 180_000,
    });
  });

  it("lists a member who chooses nothing at 0", () => {
    const cost = costOf(
      stops(stop("p001", [{ item: "p001-m1", for: ["m1"] }])),
    );
    expect(Object.keys(cost.perPersonCost).sort()).toEqual(aliases);
    expect(cost.perPersonCost.m2).toBe(0);
  });

  it("refuses an unknown place and returns no partial total", () => {
    const result = computeCost(
      stops(
        stop("p001", [{ item: "p001-m1" }]),
        stop("p999", [{ item: "p999-m1" }], "12:00"),
      ),
      group,
      catalog,
    );
    expect(result).toEqual({
      ok: false,
      errors: [
        expect.objectContaining({ pointer: "/stops/1", code: "unknown-place" }),
      ],
    });
  });

  it("refuses an unknown item and an item from another place", () => {
    const result = computeCost(
      stops(
        stop("p001", [
          { item: "p001-m1" },
          { item: "nope" },
          { item: "p002-m1" },
        ]),
      ),
      group,
      catalog,
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map(({ pointer, code }) => [pointer, code])).toEqual([
      ["/stops/0/items/1", "unknown-item"],
      ["/stops/0/items/2", "unknown-item"],
    ]);
  });

  it("refuses an amount it cannot represent exactly", () => {
    const huge = { item: "p001-m1", qty: Number.MAX_SAFE_INTEGER };
    const result = computeCost(stops(stop("p001", [huge])), group, catalog);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([expect.objectContaining({ pointer: "" })]);
  });

  it("refuses a total it cannot represent, even when each member fits", () => {
    const qty = Math.floor(Number.MAX_SAFE_INTEGER / 60_000 / 2);
    const result = computeCost(
      stops(stop("p001", [{ item: "p001-m1", qty }])),
      group,
      catalog,
    );
    expect(result.ok).toBe(false);
  });

  it("agrees with the published eval.mjs on every case", () => {
    const directory = mkdtempSync(join(tmpdir(), "travel-cost-test-"));
    try {
      const write = (name: string, lines: unknown[]) => {
        const path = join(directory, name);
        writeFileSync(path, lines.map((x) => JSON.stringify(x)).join("\n"));
        return path;
      };
      const request = (id: string) => ({
        id,
        asOf: group.asOf,
        dates: ["2026-12-14"],
        hours: { from: "08:00", to: "18:00" },
        startingPoint: "p001",
        budget: {
          kind: "group",
          total: 10_000_000,
          members: aliases.map((id) => ({ id })),
        },
        interests: Object.fromEntries(aliases.map((alias) => [alias, []])),
      });
      // The last line states a wrong cost on purpose, to show that the
      // scorer does report a mismatch when there is one.
      const lines = [
        ...CASES.map(([, plan], index) => ({
          requestId: `c${index}`,
          stops: plan,
          perPersonCost: costOf(plan).perPersonCost,
        })),
        {
          requestId: "wrong",
          stops: CASES[0]![1],
          perPersonCost: { m1: 1, m2: 60_000, m3: 60_000 },
        },
      ];
      const requests = write(
        "requests.jsonl",
        lines.map(({ requestId }) => request(requestId)),
      );
      const plans = write(
        "plans.jsonl",
        lines.map((line) => ({ ...line, toolCalls: 0, seconds: 1 })),
      );
      const report = join(directory, "report.json");
      const run = spawnSync(
        process.execPath,
        [
          join(root, "data/travel-eval/eval.mjs"),
          ...["--data", data],
          ...["--requests", requests, "--plans", plans, "--json", report],
        ],
        { encoding: "utf8" },
      );
      expect(run.status, run.stderr).toBe(1);
      const { violations } = JSON.parse(readFileSync(report, "utf8")) as {
        violations: { request: string; rule: string }[];
      };
      const mismatched = violations
        .filter((entry) => entry.rule === "COST_MISMATCH")
        .map((entry) => entry.request);
      expect(mismatched).toEqual(["wrong"]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
