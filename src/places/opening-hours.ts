import {
  clockMinute,
  type OpeningHours,
  type Weekday,
  WEEKDAYS,
} from "./catalog.model.js";

const DAY = 24 * 60;
const WEEK = 7 * DAY;

interface Interval {
  start: number;
  end: number;
}

// Repeat the weekly schedule on either side of the queried week. The previous
// Sunday can spill into Monday; an overnight query can cross into next week.
function intervals(hours: OpeningHours, weekday: Weekday): Interval[] {
  const queryDay = WEEKDAYS.indexOf(weekday);
  const result: Interval[] = [];
  for (const weekOffset of [-WEEK, 0, WEEK]) {
    for (let day = 0; day < WEEKDAYS.length; day += 1) {
      for (const [opens, closes] of hours[WEEKDAYS[day]!]) {
        result.push({
          start:
            weekOffset + (day - queryDay) * DAY + clockMinute(opens, false)!,
          end: weekOffset + (day - queryDay) * DAY + clockMinute(closes, true)!,
        });
      }
    }
  }
  return result.sort((left, right) => left.start - right.start);
}

// from is in the selected weekday; to may be beyond midnight. Both helpers
// use half-open intervals, so a closing endpoint does not count as open.
export function overlapsOpening(
  hours: OpeningHours,
  weekday: Weekday,
  from: number,
  to: number,
): boolean {
  if (to <= from) return false;
  return intervals(hours, weekday).some(
    ({ start, end }) => start < to && end > from,
  );
}

export function isOpenAt(
  hours: OpeningHours,
  weekday: Weekday,
  minute: number,
): boolean {
  return overlapsOpening(hours, weekday, minute, minute + 1);
}

export function isOpenThroughout(
  hours: OpeningHours,
  weekday: Weekday,
  from: number,
  to: number,
): boolean {
  if (to <= from) return false;
  let coveredUntil = from;
  for (const { start, end } of intervals(hours, weekday)) {
    if (end <= coveredUntil) continue;
    if (start > coveredUntil) return false;
    coveredUntil = end;
    if (coveredUntil >= to) return true;
  }
  return false;
}
