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
import { evalRequest, publishedData, scoreWithEval } from "./eval-runner.js";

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

// weather.json as the eval reads it, and the same file as our forecast.
interface WeatherFile {
  days: Record<string, { holiday: string | null; rain: (number | null)[] }>;
}

function forecastFrom(weather: WeatherFile): WeatherForecast {
  return {
    rainChance: (date, hour) => weather.days[date]?.rain[hour] ?? null,
    holiday: (date) => weather.days[date]?.holiday ?? null,
  };
}

// A data folder for eval.mjs and the forecast our side reads from it, so both
// see the same weather.
interface DataSet {
  readonly dir: string;
  readonly forecast: WeatherForecast;
}

const publishedWeather = JSON.parse(
  readFileSync(join(data, "weather.json"), "utf8"),
) as WeatherFile;
const shared: DataSet = { dir: data, forecast: forecastFrom(publishedWeather) };

type Line = string | { item: string; qty?: number; for?: string[] };

// A one-hour stop. A line given as a string is that item for everyone.
const stop = (place: string, items: Line[], start = "09:00") => ({
  date: "2026-12-14",
  place,
  start,
  end: `${String(Number(start.slice(0, 2)) + 1).padStart(2, "0")}:00`,
  items: items.map((line) =>
    typeof line === "string" ? { item: line } : line,
  ),
});

const aliasesOf = (trip: TripContext) =>
  trip.participants.map(({ alias }) => alias);

// Goes through the plan schema, so defaults are filled in as in a real run.
function parse(raw: unknown[], trip: TripContext): PlanStop[] {
  const result = parsePlan({ stops: raw }, aliasesOf(trip));
  if (!result.ok) throw new Error(JSON.stringify(result.errors));
  return result.stops;
}
const stops = (...raw: unknown[]) => parse(raw, context);

const validate = (
  plan: PlanStop[],
  trip = context,
  forecast = shared.forecast,
) => validatePlan(plan, trip, catalog, forecast);

// [pointer, code], plus the member when there is one, for the codes under
// test, in a stable order.
const found = (violations: Violation[], codes: readonly string[]) =>
  violations
    .filter(({ code }) => codes.includes(code))
    .map(({ pointer, code, alias }) =>
      alias ? [pointer, code, alias] : [pointer, code],
    )
    .sort();

// The eval's 1-based stop number, or null for a fault of the whole plan.
function stopNumber(pointer: string): number | null {
  const match = /^\/stops\/(\d+)/.exec(pointer);
  return match ? Number(match[1]) + 1 : null;
}

// Scores every case with the published eval.mjs and requires the same faults
// on the same stops, for the same members and dates. Item pointers are
// compared at stop level, because the eval reports no item index.
function expectSameAsEval(
  cases: readonly (readonly [
    name: string,
    plan: PlanStop[],
    ...rest: unknown[],
  ])[],
  evalCode: Readonly<Record<string, string>>,
  trip = context,
  dataSet = shared,
) {
  const reported = scoreWithEval(
    cases.map(([, plan], index) => ({
      request: evalRequest(`c${index}`, trip),
      stops: plan,
      perPersonCost: Object.fromEntries(aliasesOf(trip).map((a) => [a, 0])),
    })),
    dataSet.dir,
  );
  const evalCodes = Object.values(evalCode);
  for (const [index, [name, plan]] of cases.entries()) {
    const ours = validate(plan, trip, dataSet.forecast)
      .filter(({ code }) => code in evalCode)
      .map(({ pointer, code, alias, date }) =>
        [stopNumber(pointer), evalCode[code], alias, date].join(),
      );
    const theirs = reported
      .filter((v) => v.request === `c${index}` && evalCodes.includes(v.rule))
      .map((v) => [v.stop, v.rule, v.member, v.date].join());
    expect(theirs.sort(), name).toEqual(ours.sort());
  }
}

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
    expectSameAsEval(CASES, {
      "unknown-place": "PLACE_NOT_FOUND",
      "unknown-item": "ITEM_NOT_FOUND",
      "place-not-candidate": "PLACE_NOT_CANDIDATE",
    });
  });
});

describe("validatePlan: every member chooses an item", () => {
  const group: TripContext = {
    ...context,
    participants: ["m1", "m2"].map((alias) => ({
      alias,
      capVnd: null,
      interests: [],
      visitedPlaceIds: [],
    })),
    budget: { mode: "group", totalBudgetVnd: 10_000_000 },
  };
  const plan = (...raw: unknown[]) => parse(raw, group);
  const CODES = ["no-item"];
  const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
    ["one line for everyone", plan(stop("p001", ["p001-m1"])), []],
    [
      "a separate line for each member",
      plan(
        stop("p001", [
          { item: "p001-m1", for: ["m1"] },
          { item: "p001-m2", for: ["m2"] },
        ]),
      ),
      [],
    ],
    ["a free item, which still counts", plan(stop("p001", ["p001-m3"])), []],
    [
      "a member with no line",
      plan(stop("p001", [{ item: "p001-m1", for: ["m1"] }])),
      [["/stops/0", "no-item", "m2"]],
    ],
    [
      "a stop with no lines at all",
      plan(stop("p001", [])),
      [
        ["/stops/0", "no-item", "m1"],
        ["/stops/0", "no-item", "m2"],
      ],
    ],
    [
      "an unknown item, which still counts as a choice",
      plan(stop("p001", ["nope"])),
      [],
    ],
    ["an unknown place", plan(stop("p999", [])), []],
    ["a place that is not a candidate", plan(stop("p002", [])), []],
    [
      "each stop on its own",
      plan(
        stop("p001", ["p001-m1"]),
        stop("p003", [{ item: "p003-m1", for: ["m2"] }], "11:00"),
      ),
      [["/stops/1", "no-item", "m1"]],
    ],
  ];

  it.each(CASES)("reports %s", (_name, stops, expected) => {
    expect(found(validate(stops, group), CODES)).toEqual(expected);
  });

  it("agrees with the published eval.mjs on every case", () => {
    expectSameAsEval(CASES, { "no-item": "NO_ITEM" }, group);
  });
});

describe("validatePlan: inside the request", () => {
  // Two requested days, 08:00 to 18:00. asOf is the first.
  const trip: TripContext = {
    ...context,
    days: ["2026-12-14", "2026-12-15"].map((date) => ({
      date,
      startTime: "08:00",
      endTime: "18:00",
      startPlaceId: "p001",
    })),
  };
  const plan = (...raw: unknown[]) => parse(raw, trip);
  const visit = (changes: Record<string, string>, place = "p001") => ({
    ...stop(place, [`${place}-m1`]),
    ...changes,
  });
  const CODES = ["outside-request"];
  const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
    ["a stop inside the hours", plan(visit({})), []],
    [
      "stops that touch the start and the end of the hours",
      plan(
        visit({ start: "08:00", end: "09:00" }),
        visit({ date: "2026-12-15", start: "17:00", end: "18:00" }),
      ),
      [],
    ],
    [
      "a stop that starts too early",
      plan(visit({ start: "07:30", end: "09:00" })),
      [["/stops/0", "outside-request"]],
    ],
    [
      "a stop that ends too late",
      plan(visit({ start: "17:30", end: "18:30" })),
      [["/stops/0", "outside-request"]],
    ],
    [
      "a date that was not requested",
      plan(visit({ date: "2026-12-16" })),
      [["/stops/0", "outside-request"]],
    ],
    [
      "a date before asOf",
      plan(visit({ date: "2026-12-13" })),
      [["/stops/0", "outside-request"]],
    ],
    [
      "an unknown place, which is still checked",
      plan(visit({ start: "06:00", end: "07:00" }, "p999")),
      [["/stops/0", "outside-request"]],
    ],
    [
      "each stop on its own",
      plan(visit({}), visit({ date: "2026-12-16" })),
      [["/stops/1", "outside-request"]],
    ],
  ];

  it.each(CASES)("reports %s", (_name, stops, expected) => {
    expect(found(validate(stops, trip), CODES)).toEqual(expected);
  });

  it("uses each day's own hours", () => {
    const late: TripContext = {
      ...trip,
      days: [trip.days[0]!, { ...trip.days[1]!, endTime: "22:00" }],
    };
    const evening = { start: "20:00", end: "21:00" };
    const stops = parse(
      [visit(evening), visit({ ...evening, date: "2026-12-15" })],
      late,
    );
    expect(found(validate(stops, late), CODES)).toEqual([
      ["/stops/0", "outside-request"],
    ]);
  });

  it("agrees with the published eval.mjs on every case", () => {
    expectSameAsEval(CASES, { "outside-request": "OUTSIDE_REQUEST" }, trip);
  });
});

describe("validatePlan: a stop on every requested date", () => {
  const trip: TripContext = {
    ...context,
    days: ["2026-12-14", "2026-12-15"].map((date) => ({
      date,
      startTime: "08:00",
      endTime: "18:00",
      startPlaceId: "p001",
    })),
  };
  const plan = (...raw: unknown[]) => parse(raw, trip);
  const on = (date: string, place = "p001") => ({
    ...stop(place, [`${place}-m1`]),
    date,
  });
  const CODES = ["empty-day"];
  const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
    ["a stop on each date", plan(on("2026-12-14"), on("2026-12-15")), []],
    ["a date with no stop", plan(on("2026-12-14")), [["/stops", "empty-day"]]],
    [
      "an empty plan, one fault per date",
      plan(),
      [
        ["/stops", "empty-day"],
        ["/stops", "empty-day"],
      ],
    ],
    [
      "a stop at an unknown place, which still counts",
      plan(on("2026-12-14"), on("2026-12-15", "p999")),
      [],
    ],
    [
      "a stop on a date that was not requested, which does not count",
      plan(on("2026-12-14"), on("2026-12-16")),
      [["/stops", "empty-day"]],
    ],
  ];

  it.each(CASES)("reports %s", (_name, stops, expected) => {
    expect(found(validate(stops, trip), CODES)).toEqual(expected);
  });

  it("names the empty date", () => {
    const [fault] = validate(plan(on("2026-12-14")), trip).filter(
      ({ code }) => code === "empty-day",
    );
    expect(fault).toMatchObject({ pointer: "/stops", date: "2026-12-15" });
  });

  it("agrees with the published eval.mjs on every case", () => {
    expectSameAsEval(CASES, { "empty-day": "EMPTY_DAY" }, trip);
  });
});

describe("validatePlan: open for the whole stop", () => {
  // Monday and Tuesday, all day, so only opening hours limit the stops.
  const trip: TripContext = {
    ...context,
    days: ["2026-12-14", "2026-12-15"].map((date) => ({
      date,
      startTime: "00:00",
      endTime: "24:00",
      startPlaceId: "p001",
    })),
  };
  const MON = "2026-12-14";
  const TUE = "2026-12-15";
  const at = (place: string, date: string, start: string, end: string) => ({
    ...stop(place, [`${place}-m1`]),
    date,
    start,
    end,
  });
  const plan = (...raw: unknown[]) => parse(raw, trip);
  const closedAt0 = [["/stops/0", "closed"]];
  const CODES = ["closed"];
  // p001 opens 07:30-17:30 daily. p005 opens 07:30-11:30 and 13:30-17:00 on
  // Monday. p008 is closed on Monday. p098 opens 14:00-26:00 daily, so
  // Monday's hours run into Tuesday until 02:00.
  const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
    ["a stop inside the hours", plan(at("p001", MON, "09:00", "10:00")), []],
    [
      "a stop from opening to closing",
      plan(at("p001", MON, "07:30", "17:30")),
      [],
    ],
    [
      "a stop that starts before opening",
      plan(at("p001", MON, "07:00", "08:00")),
      closedAt0,
    ],
    [
      "a stop that ends after closing",
      plan(at("p001", MON, "17:00", "18:00")),
      closedAt0,
    ],
    [
      "a stop in the morning period",
      plan(at("p005", MON, "10:30", "11:30")),
      [],
    ],
    [
      "a stop across the midday break",
      plan(at("p005", MON, "11:00", "14:00")),
      closedAt0,
    ],
    [
      "a stop inside the midday break",
      plan(at("p005", MON, "12:00", "13:00")),
      closedAt0,
    ],
    [
      "a weekday the place is closed",
      plan(at("p008", MON, "09:00", "10:00")),
      closedAt0,
    ],
    [
      "the same place on a day it opens",
      plan(at("p008", TUE, "09:00", "10:00")),
      [],
    ],
    ["a stop until midnight", plan(at("p098", MON, "23:00", "24:00")), []],
    [
      "a stop after midnight, inside the previous day's hours",
      plan(at("p098", TUE, "00:30", "02:00")),
      [],
    ],
    [
      "a stop after the previous day's hours have ended",
      plan(at("p098", TUE, "02:00", "03:00")),
      closedAt0,
    ],
    [
      "a place that is not a candidate, which is still checked",
      plan(at("p002", MON, "09:00", "10:00")),
      closedAt0,
    ],
    ["an unknown place", plan(at("p999", MON, "09:00", "10:00")), []],
  ];

  it.each(CASES)("reports %s", (_name, stops, expected) => {
    expect(found(validate(stops, trip), CODES)).toEqual(expected);
  });

  it("agrees with the published eval.mjs on every case", () => {
    expectSameAsEval(CASES, { closed: "CLOSED" }, trip);
  });
});

describe("validatePlan: time to travel between stops", () => {
  // Monday and Tuesday, 08:00 to 18:00, from p001.
  const trip: TripContext = {
    ...context,
    days: ["2026-12-14", "2026-12-15"].map((date) => ({
      date,
      startTime: "08:00",
      endTime: "18:00",
      startPlaceId: "p001",
    })),
  };
  const MON = "2026-12-14";
  const TUE = "2026-12-15";
  const at = (place: string, start: string, end: string, date = MON) => ({
    ...stop(place, [`${place}-m1`]),
    date,
    start,
    end,
  });
  const plan = (...raw: unknown[]) => parse(raw, trip);
  const fault = (i: number) => [`/stops/${i}`, "travel-time"];
  const CODES = ["travel-time"];
  // Published motorbike minutes: p001 to p003 is 8, p003 to p001 is 9,
  // p001 to p004 is 6, and p001 to p014 is 7.
  const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
    [
      "a first stop exactly the travel time after the start",
      plan(at("p003", "08:08", "09:00")),
      [],
    ],
    [
      "a first stop too soon after the start",
      plan(at("p003", "08:07", "09:00")),
      [fault(0)],
    ],
    [
      "a gap equal to the travel time",
      plan(at("p001", "09:00", "10:00"), at("p003", "10:08", "11:00")),
      [],
    ],
    [
      "the same gap in the other direction, which takes longer",
      plan(at("p003", "09:00", "10:00"), at("p001", "10:08", "11:00")),
      [fault(1)],
    ],
    [
      "overlapping stops",
      plan(at("p001", "09:00", "10:00"), at("p004", "09:30", "10:30")),
      [fault(1)],
    ],
    [
      "two stops at the same place with no gap",
      plan(at("p001", "09:00", "10:00"), at("p001", "10:00", "11:00")),
      [],
    ],
    [
      "stops written out of order, checked in time order",
      plan(at("p003", "10:07", "11:00"), at("p001", "09:00", "10:00")),
      [fault(0)],
    ],
    [
      "an unknown place, with no leg into it or out of it",
      plan(
        at("p001", "09:00", "10:00"),
        at("p999", "10:00", "10:30"),
        at("p003", "10:30", "11:00"),
      ),
      [],
    ],
    [
      "a first stop before the window, left to outside-request",
      plan(at("p014", "07:30", "08:30")),
      [],
    ],
    [
      "each day leaves the start again",
      plan(at("p001", "16:00", "17:00"), at("p003", "08:08", "09:00", TUE)),
      [],
    ],
    [
      "each fault reported on the later stop",
      plan(
        at("p003", "08:00", "09:00"),
        at("p001", "09:05", "10:00"),
        at("p004", "10:06", "11:00"),
      ),
      [fault(0), fault(1)],
    ],
  ];

  it.each(CASES)("reports %s", (_name, stops, expected) => {
    expect(found(validate(stops, trip), CODES)).toEqual(expected);
  });

  it("reports a start place with no route", () => {
    const nowhere: TripContext = {
      ...trip,
      days: [{ ...trip.days[0]!, startPlaceId: "p999" }],
    };
    const stops = parse([at("p001", "09:00", "10:00")], nowhere);
    expect(validate(stops, nowhere)).toContainEqual(
      expect.objectContaining({
        pointer: "/stops/0",
        code: "travel-time",
        detail: expect.stringContaining("no route"),
      }),
    );
  });

  it("agrees with the published eval.mjs on every case", () => {
    expectSameAsEval(CASES, { "travel-time": "TRAVEL_TIME" }, trip);
  });
});

describe("validatePlan: within each member's limit", () => {
  // p001-m1 costs 60,000, p001-m2 30,000 and p001-m3 nothing.
  const CODES = ["over-member-cap"];
  const at = (items: Line[], start = "09:00") => stop("p001", items, start);
  const member = (alias: string, capVnd: number | null) => ({
    alias,
    capVnd,
    interests: [],
    visitedPlaceIds: [],
  });

  describe("on a personal trip", () => {
    const solo: TripContext = {
      ...context,
      budget: { mode: "individual", amountVnd: 90_000 },
    };
    const plan = (...raw: unknown[]) => parse(raw, solo);
    const over = [["", "over-member-cap", "me"]];
    const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
      ["spending under the amount", plan(at(["p001-m1"])), []],
      ["spending exactly the amount", plan(at(["p001-m1", "p001-m2"])), []],
      [
        "spending over the amount",
        plan(at([{ item: "p001-m1", qty: 2 }])),
        over,
      ],
      [
        "spending over it across stops",
        plan(at(["p001-m1"]), at(["p001-m1"], "11:00")),
        over,
      ],
      [
        "an unknown item next to known lines that are over",
        plan(at([{ item: "p001-m1", qty: 2 }, "nope"])),
        over,
      ],
      ["free entry", plan(at(["p001-m3"])), []],
    ];

    it.each(CASES)("reports %s", (_name, stops, expected) => {
      expect(found(validate(stops, solo), CODES)).toEqual(expected);
    });

    it("agrees with the published eval.mjs on every case", () => {
      expectSameAsEval(CASES, { "over-member-cap": "OVER_AMOUNT" }, solo);
    });
  });

  describe("in a group", () => {
    // The lowest cap is m1's 100,000. m3 set no cap.
    const group: TripContext = {
      ...context,
      participants: [
        member("m1", 100_000),
        member("m2", 200_000),
        member("m3", null),
      ],
      budget: { mode: "group", totalBudgetVnd: 10_000_000 },
    };
    const plan = (...raw: unknown[]) => parse(raw, group);
    const twoTickets = (who: string) => ({
      item: "p001-m1",
      qty: 2,
      for: [who],
    });
    const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
      ["everyone under the lowest cap", plan(at(["p001-m1"])), []],
      [
        "a member under their own cap but over the lowest",
        plan(at(["p001-m3", twoTickets("m2")])),
        [["", "over-member-cap", "m2"]],
      ],
      [
        "a member with no cap, still bound by the lowest",
        plan(at(["p001-m3", twoTickets("m3")])),
        [["", "over-member-cap", "m3"]],
      ],
      [
        "every member over, each reported",
        plan(at([{ item: "p001-m1", qty: 2 }])),
        [
          ["", "over-member-cap", "m1"],
          ["", "over-member-cap", "m2"],
          ["", "over-member-cap", "m3"],
        ],
      ],
    ];

    it.each(CASES)("reports %s", (_name, stops, expected) => {
      expect(found(validate(stops, group), CODES)).toEqual(expected);
    });

    it("agrees with the published eval.mjs on every case", () => {
      expectSameAsEval(CASES, { "over-member-cap": "OVER_CAP" }, group);
    });

    it("binds nobody but the total when no member set a cap", () => {
      const uncapped: TripContext = {
        ...group,
        participants: ["m1", "m2", "m3"].map((alias) => member(alias, null)),
      };
      const CASE: [string, PlanStop[]] = [
        "a large spend",
        parse([at([{ item: "p001-m1", qty: 10 }])], uncapped),
      ];
      expect(found(validate(CASE[1], uncapped), CODES)).toEqual([]);
      expectSameAsEval([CASE], { "over-member-cap": "OVER_CAP" }, uncapped);
    });
  });
});

describe("validatePlan: within the group total", () => {
  // p001-m1 costs 60,000, p001-m2 30,000 and p001-m3 nothing. Nobody set a
  // cap, so only the total binds.
  const group: TripContext = {
    ...context,
    participants: ["m1", "m2", "m3"].map((alias) => ({
      alias,
      capVnd: null,
      interests: [],
      visitedPlaceIds: [],
    })),
    budget: { mode: "group", totalBudgetVnd: 180_000 },
  };
  const plan = (...raw: unknown[]) => parse(raw, group);
  const at = (items: Line[], start = "09:00") => stop("p001", items, start);
  const over = [["", "over-group-total"]];
  const CODES = ["over-group-total"];
  const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
    ["spending under the total", plan(at(["p001-m2"])), []],
    ["spending exactly the total", plan(at(["p001-m1"])), []],
    [
      "spending over the total",
      plan(at(["p001-m1", { item: "p001-m2", for: ["m1"] }])),
      over,
    ],
    [
      "one member's spending that alone is over",
      plan(at(["p001-m3", { item: "p001-m1", qty: 4, for: ["m2"] }])),
      over,
    ],
    [
      "an unknown item next to known lines that are over",
      plan(at([{ item: "p001-m1", qty: 2 }, "nope"])),
      over,
    ],
    ["free entry", plan(at(["p001-m3"])), []],
  ];

  it.each(CASES)("reports %s", (_name, stops, expected) => {
    expect(found(validate(stops, group), CODES)).toEqual(expected);
  });

  it("does not apply to a personal trip", () => {
    const solo: TripContext = {
      ...context,
      budget: { mode: "individual", amountVnd: 10 },
    };
    const stops = parse([at(["p001-m1"])], solo);
    expect(found(validate(stops, solo), CODES)).toEqual([]);
  });

  it("agrees with the published eval.mjs on every case", () => {
    expectSameAsEval(CASES, { "over-group-total": "OVER_TOTAL" }, group);
  });
});

describe("validatePlan: no outdoor stop in the rain", () => {
  // The published weather never goes above 59%, so these tests use a copy of
  // the data with a wetter weather.json. On Monday 14 December the 13:00 and
  // 14:00 hours are 61% and 15:00 is exactly 60%. Monday 21 December, a week
  // after asOf, is 90% at 13:00 but beyond the forecast.
  const MON = "2026-12-14";
  const NEXT_MON = "2026-12-21";
  const wet = structuredClone(publishedWeather);
  wet.days[MON]!.rain[13] = 61;
  wet.days[MON]!.rain[14] = 61;
  wet.days[MON]!.rain[15] = 60;
  wet.days[NEXT_MON]!.rain[13] = 90;

  const dir = mkdtempSync(join(tmpdir(), "travel-validator-rain-"));
  for (const file of [
    "places.json",
    "menu_items.json",
    "travel_time_matrix.json",
  ])
    copyFileSync(join(data, file), join(dir, file));
  writeFileSync(join(dir, "weather.json"), JSON.stringify(wet));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const rainy: DataSet = { dir, forecast: forecastFrom(wet) };

  // All day on both Mondays. p020 is outdoors and always open; p001 is
  // indoors and open 07:30-17:30.
  const trip: TripContext = {
    ...context,
    days: [MON, NEXT_MON].map((date) => ({
      date,
      startTime: "00:00",
      endTime: "24:00",
      startPlaceId: "p001",
    })),
  };
  const at = (place: string, start: string, end: string, date = MON) => ({
    ...stop(place, [`${place}-m1`]),
    date,
    start,
    end,
  });
  const plan = (...raw: unknown[]) => parse(raw, trip);
  const wetAt0 = [["/stops/0", "rain"]];
  const CODES = ["rain"];
  const CASES: [name: string, plan: PlanStop[], expected: string[][]][] = [
    ["an outdoor stop in a dry hour", plan(at("p020", "10:00", "11:00")), []],
    [
      "an outdoor stop in a wet hour",
      plan(at("p020", "13:00", "14:00")),
      wetAt0,
    ],
    [
      "an outdoor stop ending when the wet hour starts",
      plan(at("p020", "12:00", "13:00")),
      [],
    ],
    [
      "an outdoor stop reaching into a wet hour",
      plan(at("p020", "12:30", "13:30")),
      wetAt0,
    ],
    [
      "an outdoor stop in an hour of exactly 60%",
      plan(at("p020", "15:00", "16:00")),
      [],
    ],
    ["an indoor stop in a wet hour", plan(at("p001", "13:00", "14:00")), []],
    [
      "an outdoor stop beyond the forecast",
      plan(at("p020", "13:00", "14:00", NEXT_MON)),
      [],
    ],
    ["an unknown place", plan(at("p999", "13:00", "14:00")), []],
  ];

  it.each(CASES)("reports %s", (_name, stops, expected) => {
    const violations = validate(stops, trip, rainy.forecast);
    expect(found(violations, CODES)).toEqual(expected);
  });

  it("names every wet hour", () => {
    const stops = plan(at("p020", "12:30", "15:30"));
    const violations = validate(stops, trip, rainy.forecast);
    const fault = violations.find(({ code }) => code === "rain");
    expect(fault?.detail).toContain("13:00, 14:00.");
  });

  it("refuses to treat a missing forecast as dry", () => {
    const gaps: WeatherForecast = { ...rainy.forecast, rainChance: () => null };
    const stops = plan(at("p020", "10:00", "11:00"));
    expect(() => validate(stops, trip, gaps)).toThrow(/No forecast/);
  });

  it("agrees with the published eval.mjs on every case", () => {
    expectSameAsEval(CASES, { rain: "RAIN" }, trip, rainy);
  });
});
