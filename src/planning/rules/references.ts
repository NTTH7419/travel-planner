// Every stop names a known candidate place, and every line a menu item of
// that place.

import { isCandidate } from "../../places/catalog.model.js";
import {
  placeNotCandidate,
  unknownItem,
  unknownPlace,
  type Violation,
} from "../violations.js";
import type { Rule } from "./rule.js";

export const referenceViolations: Rule = ({ stops, catalog }) =>
  stops.flatMap((stop, i) => {
    const place = catalog.place(stop.place);
    // Items of an unknown place cannot be checked, so they are not reported.
    if (!place) return [unknownPlace(i, stop.place)];

    const violations: Violation[] = [];
    if (!isCandidate(place, catalog.menuForPlace(place.id)))
      violations.push(placeNotCandidate(i, place.id));
    stop.items.forEach((line, j) => {
      if (catalog.priceOf(place.id, line.item) === undefined)
        violations.push(unknownItem(i, j, place.id, line.item));
    });
    return violations;
  });
