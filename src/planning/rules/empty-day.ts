// Every requested date has a stop, or an empty plan would pass every rule.
// Any stop counts, even one at an unknown place: that has its own fault.

import { emptyDay } from "../violations.js";
import type { Rule } from "./rule.js";

export const emptyDayViolations: Rule = ({ stops, context }) => {
  const planned = new Set(stops.map(({ date }) => date));
  return context.days
    .filter(({ date }) => !planned.has(date))
    .map(({ date }) => emptyDay(date));
};
