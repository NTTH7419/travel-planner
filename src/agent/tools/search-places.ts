// search_places: candidate places that match every filter given, the best
// fits first. See section 6 of docs/contract/eval.md.
//
// At most SEARCH_LIMIT places are shown, to keep a small model's context. A
// cut answer says how many places matched and how many of each type, so the
// model can narrow the search instead of guessing.

import { z } from "zod";
import { CATEGORIES, type CatalogPlace } from "../../places/catalog.model.js";
import type { CatalogStore } from "../../places/catalog.store.js";
import { isOpenAt, overlapsOpening } from "../../places/opening-hours.js";
import { addDays, minuteOf, weekdayOf } from "../../planning/clock.js";
import {
  localDateSchema,
  localTimeSchema,
} from "../../planning/plan.schema.js";
import { isCandidatePlace } from "../../planning/rules/candidate.js";
import type { TripContext } from "../../trips/trip.context.js";
import type { ToolResult } from "../limited-toolbox.js";
import { checkArgs, nonEmptyText, type ToolSession } from "./tool.js";

// Chosen for the model's context: 20 short entries are about 800 tokens. No
// type has more places than this, so a search by type is never cut.
export const SEARCH_LIMIT = 20;

const searchArgs = z.strictObject({
  type: nonEmptyText.optional(),
  district: nonEmptyText.optional(),
  setting: z.enum(["indoor", "outdoor"]).optional(),
  date: localDateSchema.optional(),
  time: localTimeSchema.optional(),
  priceLevel: z.int().min(1).max(4).optional(),
});
type Filters = z.output<typeof searchArgs>;

const DAY = 24 * 60;

export function searchPlaces(raw: unknown, session: ToolSession): ToolResult {
  const args = checkArgs(searchArgs, raw);
  if (!args.ok) return args;
  const known = knownValuesFor(args.value, session.catalog);
  if (known) return { ok: true, value: { ...NO_MATCHES, known } };
  const matches = matchingPlaces(args.value, session);
  const ranked = bestFitsFirst(matches, session.context);
  const shown = ranked.slice(0, SEARCH_LIMIT);
  return { ok: true, value: searchAnswer(ranked, shown) };
}

const NO_MATCHES = { total: 0, shown: 0, places: [] };

// A type or district the catalog does not have matches nothing. The answer
// then lists the values it does have, so the next call can be right.
function knownValuesFor(filters: Filters, catalog: CatalogStore) {
  const { type, district } = filters;
  const types: readonly string[] = CATEGORIES;
  const districts = districtsOf(catalog);
  const known: { type?: readonly string[]; district?: readonly string[] } = {};
  if (type !== undefined && !types.includes(type)) known.type = types;
  if (district !== undefined && !districts.includes(district)) {
    known.district = districts;
  }
  if (Object.keys(known).length === 0) return null;
  return known;
}

function districtsOf(catalog: CatalogStore): string[] {
  const districts = catalog.allPlaces().map(({ district }) => district);
  return [...new Set(districts)].sort();
}

function matchingPlaces(
  filters: Filters,
  session: ToolSession,
): CatalogPlace[] {
  const { catalog, context } = session;
  return catalog
    .allPlaces()
    .filter((place) => isCandidatePlace(place, catalog))
    .filter((place) => matchesFilters(place, filters))
    .filter((place) => isOpenFor(place, filters, context.asOf));
}

function matchesFilters(place: CatalogPlace, filters: Filters): boolean {
  const { type, district, setting, priceLevel } = filters;
  if (type !== undefined && place.category !== type) return false;
  if (district !== undefined && place.district !== district) return false;
  if (setting !== undefined && place.indoorOutdoor !== setting) return false;
  if (priceLevel !== undefined && place.priceLevel !== priceLevel) return false;
  return true;
}

// A time asks for an instant: on the date, or on asOf without one. A date
// alone asks for any opening that day.
function isOpenFor(
  place: CatalogPlace,
  filters: Filters,
  asOf: string,
): boolean {
  const { date, time } = filters;
  const hours = place.openingHours;
  if (time !== undefined) {
    const instant = instantOf(date ?? asOf, time);
    return isOpenAt(hours, weekdayOf(instant.date), instant.minute);
  }
  if (date !== undefined) {
    return overlapsOpening(hours, weekdayOf(date), 0, DAY);
  }
  return true;
}

// 24:00 is midnight at the start of the next day.
function instantOf(date: string, time: string) {
  if (time === "24:00") return { date: addDays(date, 1), minute: 0 };
  return { date, minute: minuteOf(time) };
}

// More of the group's interests first, then cheaper, then by id so the
// same search always gives the same list.
function bestFitsFirst(
  places: readonly CatalogPlace[],
  context: TripContext,
): CatalogPlace[] {
  const wanted = groupInterests(context);
  const fit = (place: CatalogPlace) =>
    place.interests.filter((interest) => wanted.has(interest)).length;
  return [...places].sort(
    (left, right) =>
      fit(right) - fit(left) ||
      left.priceLevel - right.priceLevel ||
      left.id.localeCompare(right.id),
  );
}

// Members type their interests; place tags are lower case.
function groupInterests(context: TripContext): Set<string> {
  const lists = context.participants.map(({ interests }) => interests);
  const typed = lists.flat();
  return new Set(typed.map((interest) => interest.trim().toLowerCase()));
}

function searchAnswer(ranked: readonly CatalogPlace[], shown: CatalogPlace[]) {
  const places = shown.map(summaryOf);
  if (shown.length === ranked.length) {
    return { total: ranked.length, shown: shown.length, places };
  }
  const byType = countByType(ranked);
  return { total: ranked.length, shown: shown.length, byType, places };
}

// What the model needs to choose a place. English names read best for it;
// a place without one keeps its own name.
function summaryOf(place: CatalogPlace) {
  return {
    id: place.id,
    name: place.nameEn ?? place.name,
    type: place.category,
    district: place.district,
    setting: place.indoorOutdoor,
    priceLevel: place.priceLevel,
    durationMin: place.typicalDurationMin,
    interests: place.interests,
  };
}

function countByType(places: readonly CatalogPlace[]) {
  const counts: Record<string, number> = {};
  for (const { category } of places) {
    counts[category] = (counts[category] ?? 0) + 1;
  }
  return counts;
}
