// The place is open for the whole stop, not just when it starts. Opening
// periods past midnight and touching periods are handled by
// isOpenThroughout, which counts them as the eval does.

import {
  type CatalogPlace,
  WEEKDAYS,
  type Weekday,
} from "../../places/catalog.model.js";
import { isOpenThroughout } from "../../places/opening-hours.js";
import type { PlanStop } from "../plan.schema.js";
import { closed } from "../violations.js";
import type { Rule } from "./rule.js";

export const closedViolations: Rule = ({ stops, catalog }) =>
  stops.flatMap((stop, i) => {
    const place = catalog.place(stop.place);
    // An unknown place has its own fault, and no hours to check.
    if (!place || isOpenFor(place, stop)) return [];
    return [closed(i, place.id, stop)];
  });

function isOpenFor(place: CatalogPlace, stop: PlanStop): boolean {
  const { date, start, end } = stop;
  return isOpenThroughout(
    place.openingHours,
    weekdayOf(date),
    minuteOf(start),
    minuteOf(end),
  );
}

// Dates are local to Vietnam; reading them as UTC keeps the weekday right.
function weekdayOf(date: string): Weekday {
  const sundayFirst = new Date(`${date}T00:00:00Z`).getUTCDay();
  return WEEKDAYS[(sundayFirst + 6) % 7]!;
}

// The plan schema allows HH:MM up to 24:00.
function minuteOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
}
