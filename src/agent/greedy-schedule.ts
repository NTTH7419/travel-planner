// The greedy schedule: code places the times and the dishes, the model only
// chose the places and their order. See the fallback in section 5 of the
// brief. Pure: no model, no tool calls.
//
// Which places get in follows the proposal's ranking, best first. When they
// are visited follows the model's order. Pinned places are chosen first, and
// a kept place only gets in when the plan still fits with every pin.

import type { CatalogMenuItem } from "../places/catalog.model.js";
import type { CatalogStore } from "../places/catalog.store.js";
import { isOpenThroughout } from "../places/opening-hours.js";
import { minuteOf, weekdayOf } from "../planning/clock.js";
import type { PlanStop } from "../planning/plan.schema.js";
import { validatePlan } from "../planning/validator.js";
import type { TripContext, TripDay } from "../trips/trip.context.js";
import type { WeatherForecast } from "../weather/weather.model.js";

export interface GreedyInput {
  readonly context: TripContext;
  readonly catalog: CatalogStore;
  readonly forecast: WeatherForecast;
  readonly ranking: readonly string[]; // kept and pinned places, best first
  readonly pinnedPlaceIds: readonly string[];
  readonly order: readonly DayOrder[]; // the model's visiting order
}

export interface DayOrder {
  readonly date: string;
  readonly placeIds: readonly string[];
}

export type GreedyResult =
  | { readonly ok: true; readonly stops: PlanStop[] }
  | { readonly ok: false; readonly unfitPins: readonly string[] };

export function greedySchedule(input: GreedyInput): GreedyResult {
  const pins = new Set(input.pinnedPlaceIds);
  const pinsOnly = planFor(pins, input);
  if (!pinsOnly) return { ok: false, unfitPins: input.pinnedPlaceIds };
  let chosen = pins;
  for (const placeId of placesToTry(input)) {
    const trial = new Set([...chosen, placeId]);
    const fits = planFor(trial, input) !== null;
    if (fits) chosen = trial;
  }
  const stops = planFor(chosen, input)!;
  return { ok: true, stops };
}

// The kept places in ranking order, without the pins, which are already in,
// and without those the model left out of its order.
function placesToTry(input: GreedyInput): string[] {
  const ordered = new Set(input.order.flatMap(({ placeIds }) => placeIds));
  const pins = new Set(input.pinnedPlaceIds);
  return input.ranking.filter(
    (placeId) => ordered.has(placeId) && !pins.has(placeId),
  );
}

// The whole trip with exactly these places, each day in the model's order,
// or null when one of them cannot be placed or the plan breaks a rule.
function planFor(
  chosen: ReadonlySet<string>,
  input: GreedyInput,
): PlanStop[] | null {
  const stops: PlanStop[] = [];
  for (const day of input.context.days) {
    const placeIds = dayOrderOf(day.date, input.order, chosen);
    const dayStops = dayPlan(day, placeIds, input);
    if (!dayStops) return null;
    stops.push(...dayStops);
  }
  const fits = followsTheRules(stops, input);
  if (!fits) return null;
  return stops;
}

function dayOrderOf(
  date: string,
  order: readonly DayOrder[],
  chosen: ReadonlySet<string>,
): string[] {
  const day = order.find((entry) => entry.date === date);
  const placeIds = day?.placeIds ?? [];
  return placeIds.filter((placeId) => chosen.has(placeId));
}

// Leaves the start place at the start of the day and visits each place as
// early as it can: after the ride there, and once it is open.
function dayPlan(
  day: TripDay,
  placeIds: readonly string[],
  input: GreedyInput,
): PlanStop[] | null {
  const stops: PlanStop[] = [];
  let leaving = { place: day.startPlaceId, at: minuteOf(day.startTime) };
  for (const placeId of placeIds) {
    const visit = earliestVisit(day, leaving, placeId, input.catalog);
    if (!visit) return null;
    const items = cheapestItemFor(placeId, input);
    const stop = { date: day.date, place: placeId, ...visit, items };
    stops.push(stop);
    leaving = { place: placeId, at: minuteOf(visit.end) };
  }
  return stops;
}

interface Leaving {
  readonly place: string;
  readonly at: number; // minute
}

// The first start, minute by minute from arrival, at which the whole visit
// fits one opening and ends by the end of the day. A day has at most 1,440
// minutes, so trying each one is quick and never misses a gap.
function earliestVisit(
  day: TripDay,
  leaving: Leaving,
  placeId: string,
  catalog: CatalogStore,
): { start: string; end: string } | null {
  const place = catalog.place(placeId);
  const ride = catalog.travelTime(leaving.place, placeId);
  if (!place || !ride) return null;
  const weekday = weekdayOf(day.date);
  const length = place.typicalDurationMin;
  const arrival = leaving.at + ride.minutes;
  const lastStart = minuteOf(day.endTime) - length;
  for (let start = arrival; start <= lastStart; start += 1) {
    const end = start + length;
    const open = isOpenThroughout(place.openingHours, weekday, start, end);
    if (open) return { start: timeOf(start), end: timeOf(end) };
  }
  return null;
}

// The cheapest item on the menu, once for every member. Every member needs
// an item at every stop, even where entry is free. A tie goes to the lower
// item id, so the same input always gives the same plan.
function cheapestItemFor(placeId: string, input: GreedyInput) {
  const menu = input.catalog.menuForPlace(placeId);
  const choices = mainItemsOf(menu);
  const sorted = [...choices].sort(cheaperFirst);
  const cheapest = sorted[0];
  if (!cheapest) return [];
  const everyone = input.context.participants.map(({ alias }) => alias);
  return [{ item: cheapest.id, qty: 1, for: everyone }];
}

// A service such as motorbike parking or a camera fee is what you pay on
// top of a visit, not the visit: nobody goes to a pho shop for the parking.
// A place whose menu has only services, such as a workshop, keeps them.
function mainItemsOf(
  menu: readonly CatalogMenuItem[],
): readonly CatalogMenuItem[] {
  const main = menu.filter(({ kind }) => kind !== "service");
  if (main.length === 0) return menu;
  return main;
}

// Prices are only compared, never added: money is compute_cost's job.
function cheaperFirst(left: CatalogMenuItem, right: CatalogMenuItem): number {
  if (left.priceVnd < right.priceVnd) return -1;
  if (left.priceVnd > right.priceVnd) return 1;
  return left.id.localeCompare(right.id);
}

// The same rules as Save: hours, travel, rain, caps and the group total. A
// day with no stop is allowed while the plan is still being built; the
// final validate_plan call reports it.
function followsTheRules(stops: PlanStop[], input: GreedyInput): boolean {
  const { context, catalog, forecast } = input;
  const violations = validatePlan(stops, context, catalog, forecast);
  const breaking = violations.filter(({ code }) => code !== "empty-day");
  return breaking.length === 0;
}

function timeOf(minute: number): string {
  const hours = Math.floor(minute / 60);
  const minutes = minute % 60;
  const hh = String(hours).padStart(2, "0");
  const mm = String(minutes).padStart(2, "0");
  return `${hh}:${mm}`;
}
