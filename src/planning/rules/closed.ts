// The place is open for the whole stop, not just when it starts. Opening
// periods past midnight and touching periods are handled by
// isOpenThroughout, which counts them as the eval does.

import type { CatalogPlace } from "../../places/catalog.model.js";
import { isOpenThroughout } from "../../places/opening-hours.js";
import { minuteOf, weekdayOf } from "../clock.js";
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
  const weekday = weekdayOf(stop.date);
  const from = minuteOf(stop.start);
  const to = minuteOf(stop.end);
  return isOpenThroughout(place.openingHours, weekday, from, to);
}
