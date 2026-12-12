// Stops stay inside what the trip asked for: its dates, each day's hours, and
// nothing before asOf.

import type { TripContext } from "../../trips/trip.context.js";
import type { PlanStop } from "../plan.schema.js";
import { outsideRequest } from "../violations.js";
import type { Rule } from "./rule.js";

export const outsideRequestViolations: Rule = ({ stops, context }) =>
  stops.flatMap((stop, i) => {
    const reason = whyOutside(stop, context);
    return reason ? [outsideRequest(i, reason)] : [];
  });

// Dates and zero-padded times compare correctly as text.
function whyOutside(stop: PlanStop, context: TripContext): string | null {
  if (stop.date < context.asOf) return `${stop.date} is before ${context.asOf}`;
  const day = context.days.find(({ date }) => date === stop.date);
  if (!day) return `${stop.date} is not a requested date`;
  if (stop.start < day.startTime || stop.end > day.endTime)
    return `the hours on ${day.date} are ${day.startTime}-${day.endTime}`;
  return null;
}
