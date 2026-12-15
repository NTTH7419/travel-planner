import { describe, expect, it } from "vitest";
import { FAKE_CONTEXT, FAKE_PROPOSAL } from "../src/agent/agent.fake.js";
import {
  greedySchedule,
  type GreedyInput,
} from "../src/agent/greedy-schedule.js";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { computeCost } from "../src/planning/cost.js";
import type { PlanStop } from "../src/planning/plan.schema.js";
import { validatePlan } from "../src/planning/validator.js";
import type { TripContext } from "../src/trips/trip.context.js";
import { fileWeather } from "../src/weather/weather.file.js";
import { evalRequest, publishedData, scoreWithEval } from "./eval-runner.js";

// Dev request d03: Tuesday 15 December, 09:00 to 20:00 from p017.
const catalog = new CatalogStore(loadCatalogFiles(publishedData));
const forecast = await fileWeather(publishedData).load(
  FAKE_CONTEXT.asOf,
  FAKE_CONTEXT.days.map(({ date }) => date),
);
const DATE = "2026-12-15";
const RANKING = FAKE_PROPOSAL.places.map(({ placeId }) => placeId);
const MODEL_ORDER = [
  "p003",
  "p095",
  "p063",
  "p139",
  "p067",
  "p001",
  "p097",
  "p077",
  "p054",
];

// A one-day order given as a plain list of place ids.
type ScheduleOptions = Partial<Omit<GreedyInput, "order">> & {
  order?: string[];
};

function schedule(options: ScheduleOptions = {}) {
  const order = [{ date: DATE, placeIds: options.order ?? MODEL_ORDER }];
  return greedySchedule({
    context: FAKE_CONTEXT,
    catalog,
    forecast,
    ranking: RANKING,
    pinnedPlaceIds: [],
    ...options,
    order,
  });
}

function stopsOf(result: ReturnType<typeof greedySchedule>): PlanStop[] {
  if (!result.ok) throw new Error(`Pins do not fit: ${result.unfitPins}`);
  return result.stops;
}

const placesOf = (stops: readonly PlanStop[]) =>
  stops.map(({ place }) => place);

// d03 with the day cut to 09:00-11:00: room for the 45-minute cafe p139 or
// the 90-minute museum p003, never both.
const SHORT_DAY: TripContext = {
  ...FAKE_CONTEXT,
  days: [{ ...FAKE_CONTEXT.days[0]!, endTime: "11:00" }],
};

describe("greedySchedule", () => {
  it("makes a plan that follows every rule, as eval.mjs agrees", () => {
    const stops = stopsOf(schedule());
    expect(stops.length).toBeGreaterThanOrEqual(3);
    expect(validatePlan(stops, FAKE_CONTEXT, catalog, forecast)).toEqual([]);
    const cost = computeCost(stops, FAKE_CONTEXT, catalog);
    if (!cost.ok) throw new Error("The plan has unknown references");
    const request = evalRequest("d03", FAKE_CONTEXT);
    const perPersonCost = cost.cost.perPersonCost;
    const evalViolations = scoreWithEval([{ request, stops, perPersonCost }]);
    expect(evalViolations).toEqual([]);
  });

  it("visits the places in the model's order", () => {
    const visited = placesOf(stopsOf(schedule()));
    const positions = visited.map((placeId) => MODEL_ORDER.indexOf(placeId));
    const sorted = [...positions].sort((left, right) => left - right);
    expect(positions).toEqual(sorted);
  });

  it("lets the ranking decide when only one place fits", () => {
    const order = ["p003", "p139"];
    const context = SHORT_DAY;
    const museumFirst = schedule({ context, order, ranking: ["p003", "p139"] });
    const cafeFirst = schedule({ context, order, ranking: ["p139", "p003"] });
    expect(placesOf(stopsOf(museumFirst))).toEqual(["p003"]);
    expect(placesOf(stopsOf(cafeFirst))).toEqual(["p139"]);
  });

  it("keeps a pin that a better ranked place would push out", () => {
    const stops = stopsOf(
      schedule({
        context: SHORT_DAY,
        order: ["p003", "p139"],
        ranking: ["p003", "p139"],
        pinnedPlaceIds: ["p139"],
      }),
    );
    expect(placesOf(stops)).toEqual(["p139"]);
  });

  it("refuses pins that do not fit together", () => {
    const result = schedule({
      context: SHORT_DAY,
      order: ["p003", "p139"],
      ranking: ["p003", "p139"],
      pinnedPlaceIds: ["p003", "p139"],
    });
    expect(result).toEqual({ ok: false, unfitPins: ["p003", "p139"] });
  });

  it("never visits a place that is not in the ranking", () => {
    const withoutEscapeRoom = RANKING.filter((placeId) => placeId !== "p054");
    const stops = stopsOf(schedule({ ranking: withoutEscapeRoom }));
    expect(placesOf(stops)).not.toContain("p054");
  });

  it("gives every member the cheapest item that is not a service", () => {
    const stops = stopsOf(schedule());
    for (const stop of stops) {
      const prices = catalog
        .menuForPlace(stop.place)
        .filter(({ kind }) => kind !== "service")
        .map((item) => item.priceVnd);
      const lowest = Math.min(...prices);
      expect(stop.items).toHaveLength(1);
      const [line] = stop.items;
      expect(catalog.priceOf(stop.place, line!.item)).toBe(lowest);
      expect(line!.for).toEqual(["m1", "m2", "m3"]);
    }
  });

  it("orders pho at a pho shop, not the 5,000 VND parking", () => {
    const stops = stopsOf(schedule({ order: ["p095"], ranking: ["p095"] }));
    const [line] = stops[0]!.items;
    const item = catalog
      .menuForPlace("p095")
      .find(({ id }) => id === line!.item);
    expect(item!.kind).toBe("food");
  });

  it("stays under a low cap by leaving places out", () => {
    const participants = FAKE_CONTEXT.participants.map((member) => ({
      ...member,
      capVnd: member.alias === "m1" ? 60_000 : member.capVnd,
    }));
    const context: TripContext = { ...FAKE_CONTEXT, participants };
    const stops = stopsOf(schedule({ context }));
    expect(validatePlan(stops, context, catalog, forecast)).toEqual([]);
  });
});
