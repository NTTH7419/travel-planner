// Every member chooses at least one line at every stop, even where entry is
// free. A line whose item is unknown still counts as a choice: that fault is
// unknown-item, not no-item.

import { isCandidate } from "../../places/catalog.model.js";
import { noItem } from "../violations.js";
import type { Rule } from "./rule.js";

export const itemViolations: Rule = ({ stops, context, catalog }) =>
  stops.flatMap((stop, i) => {
    const place = catalog.place(stop.place);
    // An unknown place or a non-candidate already has its own violation.
    if (!place || !isCandidate(place, catalog.menuForPlace(place.id)))
      return [];
    const chosen = new Set(stop.items.flatMap((line) => line.for));
    return context.participants
      .filter(({ alias }) => !chosen.has(alias))
      .map(({ alias }) => noItem(i, place.id, alias));
  });
