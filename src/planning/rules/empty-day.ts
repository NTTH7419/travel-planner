// Every requested date has a stop, or an empty plan would pass every rule.
// Any stop counts, even one at an unknown place: that has its own fault.

import { emptyDay } from "../violations.js";
import type { Rule } from "./rule.js";

export const emptyDayViolations: Rule = ({ stops, context }) => {
  const plannedDates = stops.map(({ date }) => date);
  const planned = new Set(plannedDates);
  const emptyDays = context.days.filter(({ date }) => !planned.has(date));
  return emptyDays.map(({ date }) => emptyDay(date));
};
