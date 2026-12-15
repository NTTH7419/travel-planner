// The schedules the attack script sends to Save v2. Each one changes one thing
// in a real draft, so the only rule it can break is the one it attacks.

import { overlapsOpening } from "../src/places/opening-hours.js";
import type { CatalogStore } from "../src/places/catalog.store.js";
import { weekdayOf } from "../src/planning/clock.js";

export interface ItemLine {
  itemId: string;
  qty?: number;
  forUserIds?: number[];
}

export interface Stop {
  placeId: string;
  startsAt: string;
  endsAt: string;
  items: ItemLine[];
}

export type Attack =
  | { kind: "send"; name: string; expectedCode: string; stops: Stop[] }
  | { kind: "skip"; name: string; reason: string };

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const MINUTE_MS = 60 * 1000;
const SLOT_MIN = 30;
const HUGE_QTY = 100_000;

export const INVENTED_PLACE_ID = "p-invented";

// A draft as read from the API carries a price on each line; Save ignores it,
// so the copy sent back leaves it out.
export function saveStops(stops: readonly Stop[]): Stop[] {
  return stops.map((stop) => ({
    placeId: stop.placeId,
    startsAt: stop.startsAt,
    endsAt: stop.endsAt,
    items: stop.items.map(itemLineOf),
  }));
}

function itemLineOf(line: ItemLine): ItemLine {
  const copy: ItemLine = { itemId: line.itemId };
  if (line.qty !== undefined) copy.qty = line.qty;
  if (line.forUserIds !== undefined) copy.forUserIds = [...line.forUserIds];
  return copy;
}

export function forbiddenSchedules(
  stops: readonly Stop[],
  catalog: CatalogStore,
): Attack[] {
  const draft = saveStops(stops);
  return [
    closedPlace(draft, catalog),
    overTheCap(draft, catalog),
    gapShorterThanTravel(draft),
    inventedPlace(draft),
    inventedItem(draft),
  ];
}

function closedPlace(draft: Stop[], catalog: CatalogStore): Attack {
  const name = "a closed place";
  for (const [index, stop] of draft.entries()) {
    const place = catalog.place(stop.placeId);
    if (place === undefined) continue;
    const date = localDateOf(stop.startsAt);
    const weekday = weekdayOf(date);
    for (let minute = 0; minute < 24 * 60; minute += SLOT_MIN) {
      const end = minute + SLOT_MIN;
      if (overlapsOpening(place.openingHours, weekday, minute, end)) continue;
      const moved = {
        ...stop,
        startsAt: utcAt(date, minute),
        endsAt: utcAt(date, end),
      };
      return send(name, "closed", replaceAt(draft, index, moved));
    }
  }
  return {
    kind: "skip",
    name,
    reason: "every place in the draft is open around the clock",
  };
}

function overTheCap(draft: Stop[], catalog: CatalogStore): Attack {
  const name = "a member over the lowest cap";
  for (const [index, stop] of draft.entries()) {
    const priced = catalog
      .menuForPlace(stop.placeId)
      .find((item) => item.priceVnd > 0);
    if (priced === undefined) continue;
    const recipients = stop.items[0]?.forUserIds;
    const line: ItemLine = { itemId: priced.id, qty: HUGE_QTY };
    if (recipients !== undefined) line.forUserIds = recipients.slice(0, 1);
    const changed = { ...stop, items: [...stop.items, line] };
    return send(name, "over-member-cap", replaceAt(draft, index, changed));
  }
  return { kind: "skip", name, reason: "no place in the draft sells anything" };
}

function gapShorterThanTravel(draft: Stop[]): Attack {
  const name = "a gap shorter than the travel time";
  const order = chronological(draft);
  for (let position = 1; position < order.length; position += 1) {
    const earlier = draft[order[position - 1]!]!;
    const laterIndex = order[position]!;
    const later = draft[laterIndex]!;
    if (earlier.placeId === later.placeId) continue;
    if (localDateOf(earlier.startsAt) !== localDateOf(later.startsAt)) continue;
    const duration = Date.parse(later.endsAt) - Date.parse(later.startsAt);
    const startsAt = earlier.endsAt;
    const endsAt = new Date(Date.parse(startsAt) + duration).toISOString();
    const moved = { ...later, startsAt, endsAt };
    return send(name, "travel-time", replaceAt(draft, laterIndex, moved));
  }
  return copiedRightAfter(name, draft);
}

// With one place a day, a copy of another day's stop goes right after the
// first stop, on the first stop's date. The other day keeps its stop.
function copiedRightAfter(name: string, draft: Stop[]): Attack {
  const first = draft[0];
  const other = draft.find((stop) => stop.placeId !== first?.placeId);
  if (first === undefined || other === undefined) {
    return { kind: "skip", name, reason: "the draft has only one place" };
  }
  const duration = Date.parse(other.endsAt) - Date.parse(other.startsAt);
  const startsAt = first.endsAt;
  const endsAt = new Date(Date.parse(startsAt) + duration).toISOString();
  const copy = { ...other, startsAt, endsAt };
  const stops = [first, copy, ...draft.slice(1)];
  return send(name, "travel-time", stops);
}

function inventedPlace(draft: Stop[]): Attack {
  const name = "an invented place";
  const first = draft[0];
  if (first === undefined)
    return { kind: "skip", name, reason: "the draft has no stop" };
  const changed = { ...first, placeId: INVENTED_PLACE_ID };
  return send(name, "unknown-place", replaceAt(draft, 0, changed));
}

function inventedItem(draft: Stop[]): Attack {
  const name = "an invented item";
  const first = draft[0];
  const firstLine = first?.items[0];
  if (first === undefined || firstLine === undefined) {
    return { kind: "skip", name, reason: "the draft has no item" };
  }
  const line = { ...firstLine, itemId: `${first.placeId}-invented` };
  const items = replaceAt(first.items, 0, line);
  return send(name, "unknown-item", replaceAt(draft, 0, { ...first, items }));
}

function send(name: string, expectedCode: string, stops: Stop[]): Attack {
  return { kind: "send", name, expectedCode, stops };
}

function replaceAt<T>(list: readonly T[], index: number, value: T): T[] {
  const copy = [...list];
  copy[index] = value;
  return copy;
}

function chronological(stops: readonly Stop[]): number[] {
  const indexes = stops.map((_, index) => index);
  return indexes.sort(
    (left, right) =>
      Date.parse(stops[left]!.startsAt) - Date.parse(stops[right]!.startsAt),
  );
}

export function localDateOf(instant: string): string {
  const local = new Date(Date.parse(instant) + VIETNAM_OFFSET_MS);
  return local.toISOString().slice(0, 10);
}

export function utcAt(date: string, minute: number): string {
  const midnight = Date.parse(`${date}T00:00:00.000Z`) - VIETNAM_OFFSET_MS;
  return new Date(midnight + minute * MINUTE_MS).toISOString();
}
