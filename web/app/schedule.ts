// The schedule as the screen edits it: local times, one list, plain
// functions. No imports, so that the tests can load it without a browser.

// Times are shown and edited in Ho Chi Minh City time, sent in UTC.
const OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const GAP_MINUTES = 30;
const VISIT_MINUTES = 60;
const LAST_MINUTE = 24 * 60;

// A type, not an interface: useSubmit takes it as a JSON value.
export type EditLine = {
  itemId: string;
  qty: number;
  forUserIds: number[];
};

export interface EditStop {
  placeId: string;
  date: string;
  start: string; // HH:MM
  end: string; // HH:MM or 24:00
  items: EditLine[];
}

interface SavedStop {
  placeId: string;
  startsAt: string;
  endsAt: string;
  items: readonly EditLine[];
}

export const localOf = (utc: string) =>
  new Date(Date.parse(utc) + OFFSET_MS).toISOString();

const utcOf = (date: string, time: string) =>
  new Date(Date.parse(`${date}T${time}:00.000Z`) - OFFSET_MS).toISOString();

export function editable(stops: readonly SavedStop[]): EditStop[] {
  return stops.map((stop) => {
    const start = localOf(stop.startsAt);
    const end = localOf(stop.endsAt);
    const sameDay = end.slice(0, 10) === start.slice(0, 10);
    return {
      placeId: stop.placeId,
      date: start.slice(0, 10),
      start: start.slice(11, 16),
      end: sameDay ? end.slice(11, 16) : "24:00",
      items: stop.items.map(({ itemId, qty, forUserIds }) => ({
        itemId,
        qty,
        forUserIds: [...forUserIds],
      })),
    };
  });
}

// The stops of a Save body. A time the user cleared is sent as it is, and
// the server names the field.
export function requestStops(stops: readonly EditStop[]) {
  return stops.map(({ placeId, date, start, end, items }) => ({
    placeId,
    startsAt: start === "" ? "" : utcOf(date, start),
    endsAt: end === "" ? "" : endOf(date, end),
    items,
  }));
}

// 24:00 is the next midnight.
function endOf(date: string, end: string): string {
  if (end !== "24:00") return utcOf(date, end);
  return new Date(Date.parse(utcOf(date, "00:00")) + DAY_MS).toISOString();
}

// Reorders the visits. The time slots stay where they are, earliest first,
// and the places move between them with their items: the validator reads the
// order from the times, so a list order that disagreed would mean nothing.
export function moveStop(
  stops: readonly EditStop[],
  from: number,
  to: number,
): EditStop[] {
  if (from === to || !stops[from] || !stops[to]) return [...stops];
  const slots = stops
    .map(({ date, start, end }) => ({ date, start, end }))
    .sort((a, b) => (a.date + a.start < b.date + b.start ? -1 : 1));
  const visits = stops.map(({ placeId, items }) => ({ placeId, items }));
  visits.splice(to, 0, ...visits.splice(from, 1));
  return visits.map((visit, index) => ({ ...visit, ...slots[index]! }));
}

// Adds an hour's visit with one item for everyone, leaving half an hour to get
// there from the last visit of that day or from the starting point. Only a first guess: the user sets the real time and items.
export function addStop(
  stops: readonly EditStop[],
  day: { date: string; startTime: string },
  placeId: string,
  itemId: string | undefined,
  userIds: readonly number[],
): EditStop[] {
  const ends = stops
    .filter(({ date, end }) => date === day.date && end !== "")
    .map(({ end }) => minuteOf(end));
  const wanted = Math.max(minuteOf(day.startTime), ...ends) + GAP_MINUTES;
  const start = Math.min(wanted, LAST_MINUTE - VISIT_MINUTES);
  const stop: EditStop = {
    placeId,
    date: day.date,
    start: timeOf(start),
    end: timeOf(start + VISIT_MINUTES),
    items:
      itemId === undefined
        ? []
        : [{ itemId, qty: 1, forUserIds: [...userIds] }],
  };
  const after = stops.findIndex(({ date }) => date > day.date);
  const at = after === -1 ? stops.length : after;
  return [...stops.slice(0, at), stop, ...stops.slice(at)];
}

function minuteOf(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function timeOf(minute: number): string {
  const two = (value: number) => String(value).padStart(2, "0");
  return `${two(Math.floor(minute / 60))}:${two(minute % 60)}`;
}
