import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { parsePlan, type PlanStop } from "../src/planning/plan.schema.js";
import { validatePlan, type Violation } from "../src/planning/validator.js";
import type { TripContext } from "../src/trips/trip.context.js";
import type { WeatherForecast } from "../src/weather/weather.model.js";
import { publishedData, scoreWithEval } from "./eval-runner.js";

// A copy of the published data in which p002 has lost its menu, so it is not
// a candidate. Every published place is one, so this is the only way to test
// the rule. The published files themselves are never changed.
const data = mkdtempSync(join(tmpdir(), "travel-validator-data-"));
for (const file of ["places.json", "travel_time_matrix.json", "weather.json"])
  copyFileSync(join(publishedData, file), join(data, file));
const menu = JSON.parse(
  readFileSync(join(publishedData, "menu_items.json"), "utf8"),
) as { place_id: string }[];
writeFileSync(
  join(data, "menu_items.json"),
  JSON.stringify(menu.filter((item) => item.place_id !== "p002")),
);
afterAll(() => rmSync(data, { recursive: true, force: true }));

// The loader refuses such a catalog, so the store is built from the published
// one with the same menu removed.
const published = loadCatalogFiles(publishedData);
const catalog = new CatalogStore({
  ...published,
  menuItems: published.menuItems.filter((item) => item.placeId !== "p002"),
});

const context: TripContext = {
  asOf: "2026-12-14",
  days: [
    {
      date: "2026-12-14",
      startTime: "08:00",
      endTime: "18:00",
      startPlaceId: "p001",
    },
  ],
  participants: [
    { alias: "me", capVnd: null, interests: [], visitedPlaceIds: [] },
  ],
  budget: { mode: "individual", amountVnd: 10_000_000 },
};

// Rules that need no forecast must not ask for one.
const noForecast: WeatherForecast = {
  rainChance: () => {
    throw new Error("no forecast in this test");
  },
  holiday: () => null,
};

const stop = (place: string, items: string[], start = "09:00") => ({
  date: "2026-12-14",
  place,
  start,
  end: `${String(Number(start.slice(0, 2)) + 1).padStart(2, "0")}:00`,
  items: items.map((item) => ({ item })),
});

function stops(...raw: unknown[]): PlanStop[] {
  const result = parsePlan({ stops: raw }, ["me"]);
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.stops;
}

const validate = (plan: PlanStop[]) =>
  validatePlan(plan, context, catalog, noForecast);

// [pointer, code] for the codes under test, in a stable order.
const found = (violations: Violation[], codes: readonly string[]) =>
  violations
    .filter(({ code }) => codes.includes(code))
    .map(({ pointer, code }) => [pointer, code])
    .sort();

describe("validatePlan: places and items", () => {
  const CODES = ["unknown-place", "unknown-item", "place-not-candidate"];
  const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
    ["a known place and item", stops(stop("p001", ["p001-m1"])), []],
    [
      "an unknown place, whose items are not checked",
      stops(stop("p999", ["p999-m1", "nope"])),
      [["/stops/0", "unknown-place"]],
    ],
    [
      "an unknown item",
      stops(stop("p001", ["p001-m1", "nope"])),
      [["/stops/0/items/1", "unknown-item"]],
    ],
    [
      "an item of another place",
      stops(stop("p001", ["p003-m1"])),
      [["/stops/0/items/0", "unknown-item"]],
    ],
    [
      "a place with no menu",
      stops(stop("p002", ["p002-m1"])),
      [
        ["/stops/0", "place-not-candidate"],
        ["/stops/0/items/0", "unknown-item"],
      ],
    ],
    [
      "faults on several stops, each reported",
      stops(
        stop("p001", ["p001-m1"]),
        stop("p999", ["x"], "11:00"),
        stop("p003", ["p003-m1", "nope"], "13:00"),
      ),
      [
        ["/stops/1", "unknown-place"],
        ["/stops/2/items/1", "unknown-item"],
      ],
    ],
  ];

  it.each(CASES)("reports %s", (_name, plan, expected) => {
    expect(found(validate(plan), CODES)).toEqual(expected);
  });

  it("does not change the stops it checks", () => {
    const plan = stops(stop("p999", ["x"]), stop("p001", ["nope"], "11:00"));
    const before = structuredClone(plan);
    validate(plan);
    expect(plan).toEqual(before);
  });

  it("agrees with the published eval.mjs on every case", () => {
    const EVAL_CODE: Record<string, string> = {
      "unknown-place": "PLACE_NOT_FOUND",
      "unknown-item": "ITEM_NOT_FOUND",
      "place-not-candidate": "PLACE_NOT_CANDIDATE",
    };
    const request = (id: string) => ({
      id,
      asOf: context.asOf,
      dates: ["2026-12-14"],
      hours: { from: "08:00", to: "18:00" },
      startingPoint: "p001",
      budget: { kind: "individual", amount: 10_000_000 },
      interests: { me: [] },
    });
    const reported = scoreWithEval(
      CASES.map(([, plan], index) => ({
        request: request(`c${index}`),
        stops: plan,
        perPersonCost: { me: 0 },
      })),
      data,
    );
    for (const [index, [name, plan]] of CASES.entries()) {
      // Stops map to the eval's 1-based stop number. Item pointers are
      // compared at stop level, because the eval reports no item index.
      const ours = found(validate(plan), CODES).map(([pointer, code]) => [
        Number(pointer!.split("/")[2]) + 1,
        EVAL_CODE[code!],
      ]);
      const theirs = reported
        .filter((v) => v.request === `c${index}`)
        .filter((v) => Object.values(EVAL_CODE).includes(v.rule))
        .map((v) => [v.stop, v.rule]);
      expect(theirs.map(String).sort(), name).toEqual(ours.map(String).sort());
    }
  });
});
