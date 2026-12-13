// Every member chooses at least one line at every stop, even where entry is
// free. A line whose item is unknown still counts as a choice: that fault is
// unknown-item, not no-item.

import { noItem } from "../violations.js";
import { isCandidatePlace } from "./candidate.js";
import type { Rule } from "./rule.js";

export const itemViolations: Rule = ({ stops, context, catalog }) =>
  stops.flatMap((stop, i) => {
    const place = catalog.place(stop.place);
    // An unknown place or a non-candidate already has its own violation.
    if (!place || !isCandidatePlace(place, catalog)) return [];
    const recipients = stop.items.flatMap((line) => line.for);
    const chosen = new Set(recipients);
    const missing = context.participants.filter(
      ({ alias }) => !chosen.has(alias),
    );
    return missing.map(({ alias }) => noItem(i, place.id, alias));
  });
