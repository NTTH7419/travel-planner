// Each requested day leaves its start place at its start time. Getting to
// every stop, from the start or from the stop before, must fit in the gap by
// motorbike. Days are not linked: no ride back at the end, none from one day
// to the next. Stops on a date that was not requested are left to
// outside-request.

import type { CatalogStore } from "../../places/catalog.store.js";
import type { TripDay } from "../../trips/trip.context.js";
import { minuteOf } from "../clock.js";
import type { PlanStop } from "../plan.schema.js";
import { travelTime, type Violation } from "../violations.js";
import type { Rule } from "./rule.js";

// A stop and its position in the plan as written. Stops are sorted by time,
// but a fault still points at /stops/{index}.
interface IndexedStop {
  readonly stop: PlanStop;
  readonly index: number;
}

// Where you set off from, and when: the start of the day, or a stop you leave.
interface Departure {
  readonly place: string;
  readonly at: number; // minute
  readonly name: string;
}

export const travelTimeViolations: Rule = ({ stops, context, catalog }) =>
  context.days.flatMap((day) => {
    const schedule = scheduleOf(day.date, stops);
    return dayViolations(day, schedule, catalog);
  });

// A date's schedule: its stops in time order. The plan may be out of order;
// equal starts keep the order they were written in.
function scheduleOf(date: string, stops: readonly PlanStop[]): IndexedStop[] {
  const indexed = stops.map((stop, index) => ({ stop, index }));
  const sameDate = indexed.filter(({ stop }) => stop.date === date);
  return sameDate.sort(byStartTime);
}

const byStartTime = (a: IndexedStop, b: IndexedStop): number =>
  minuteOf(a.stop.start) - minuteOf(b.stop.start) || a.index - b.index;

function dayViolations(
  day: TripDay,
  schedule: readonly IndexedStop[],
  catalog: CatalogStore,
): Violation[] {
  const violations: Violation[] = [];
  const dayStart = minuteOf(day.startTime);
  let from: Departure | null = startOfDay(day);

  for (const [n, { stop, index }] of schedule.entries()) {
    // Travel to or from an unknown place cannot be checked.
    if (!catalog.hasPlace(stop.place)) {
      from = null;
      continue;
    }
    // A first stop before the day starts is outside-request, not travel.
    const startsEarly = n === 0 && minuteOf(stop.start) < dayStart;
    if (from && !startsEarly) {
      const problem = travelProblem(from, stop, catalog);
      if (problem) violations.push(travelTime(index, problem));
    }
    from = leaving(stop, index);
  }
  return violations;
}

const startOfDay = (day: TripDay): Departure => ({
  place: day.startPlaceId,
  at: minuteOf(day.startTime),
  name: `the start ${day.startPlaceId}`,
});

const leaving = (stop: PlanStop, index: number): Departure => ({
  place: stop.place,
  at: minuteOf(stop.end),
  name: `stop ${index}`,
});

// Why you cannot get from the departure to this stop in time, or null. The
// matrix is directed, from the departure to the stop. An equal gap is enough.
function travelProblem(
  from: Departure,
  stop: PlanStop,
  catalog: CatalogStore,
): string | null {
  const route = catalog.travelTime(from.place, stop.place);
  const gap = minuteOf(stop.start) - from.at;
  if (!route) return `no route from ${from.name}`;
  if (gap < 0) return `it starts ${-gap} min before ${from.name} ends`;
  if (route.minutes > gap)
    return `${route.minutes} min from ${from.name}, but the gap is ${gap} min`;
  return null;
}
