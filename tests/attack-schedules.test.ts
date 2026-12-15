import { describe, expect, it } from "vitest";
import {
  type Attack,
  forbiddenSchedules,
  INVENTED_PLACE_ID,
  localDateOf,
  saveStops,
  type Stop,
  utcAt,
} from "../scripts/attack-schedules.js";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { overlapsOpening } from "../src/places/opening-hours.js";
import { weekdayOf } from "../src/planning/clock.js";

const catalog = new CatalogStore(loadCatalogFiles("data"));

// The draft of the build example in docs/contract/planning.md.
const draft = [
  stop(
    "p003",
    "2026-12-15T02:30:00.000Z",
    "2026-12-15T04:00:00.000Z",
    "p003-m1",
  ),
  stop(
    "p095",
    "2026-12-15T04:45:00.000Z",
    "2026-12-15T05:45:00.000Z",
    "p095-m1",
  ),
  stop(
    "p063",
    "2026-12-15T06:30:00.000Z",
    "2026-12-15T08:00:00.000Z",
    "p063-m1",
  ),
];

function stop(
  placeId: string,
  startsAt: string,
  endsAt: string,
  itemId: string,
) {
  return {
    placeId,
    startsAt,
    endsAt,
    items: [{ itemId, qty: 1, forUserIds: [1, 2], priceVnd: 60_000 }],
  };
}

function attackNamed(attacks: Attack[], code: string): Stop[] {
  const found = attacks.find(
    (attack) => attack.kind === "send" && attack.expectedCode === code,
  );
  if (found?.kind !== "send") throw new Error(`no attack for ${code}`);
  return found.stops;
}

function changedIndexes(stops: Stop[]): number[] {
  const original = saveStops(draft);
  return stops.flatMap((value, index) =>
    JSON.stringify(value) === JSON.stringify(original[index]) ? [] : [index],
  );
}

describe("the attack schedules", () => {
  const attacks = forbiddenSchedules(draft, catalog);

  it("send the draft back without the prices Save ignores", () => {
    expect(saveStops(draft)[0]!.items[0]).toEqual({
      itemId: "p003-m1",
      qty: 1,
      forUserIds: [1, 2],
    });
  });

  it("attack each of the five rules once", () => {
    const codes = attacks.map((attack) =>
      attack.kind === "send" ? attack.expectedCode : attack.name,
    );
    expect(codes).toEqual([
      "closed",
      "over-member-cap",
      "travel-time",
      "unknown-place",
      "unknown-item",
    ]);
  });

  it("change one stop in each schedule", () => {
    for (const attack of attacks) {
      if (attack.kind !== "send") continue;
      expect(changedIndexes(attack.stops)).toHaveLength(1);
    }
  });

  it("move a stop to a time its place is closed, on the same date", () => {
    const stops = attackNamed(attacks, "closed");
    const [index] = changedIndexes(stops);
    const moved = stops[index!]!;
    const date = localDateOf(moved.startsAt);
    const from = minuteOfDay(moved.startsAt);
    const to = minuteOfDay(moved.endsAt);
    const hours = catalog.place(moved.placeId)!.openingHours;
    expect(date).toBe(localDateOf(draft[index!]!.startsAt));
    expect(overlapsOpening(hours, weekdayOf(date), from, to)).toBe(false);
  });

  it("give one member a huge quantity of a priced item", () => {
    const stops = attackNamed(attacks, "over-member-cap");
    const [index] = changedIndexes(stops);
    const added = stops[index!]!.items.at(-1)!;
    const price = catalog.priceOf(stops[index!]!.placeId, added.itemId);
    expect(price).toBeGreaterThan(0);
    expect(added.qty).toBe(100_000);
    expect(added.forUserIds).toEqual([1]);
  });

  it("start the next stop the moment the previous one ends", () => {
    const stops = attackNamed(attacks, "travel-time");
    expect(stops[1]!.startsAt).toBe(stops[0]!.endsAt);
    expect(stops[1]!.endsAt).toBe("2026-12-15T05:00:00.000Z");
  });

  it("invent a place and an item no catalog has", () => {
    const placeStops = attackNamed(attacks, "unknown-place");
    const itemStops = attackNamed(attacks, "unknown-item");
    expect(placeStops[0]!.placeId).toBe(INVENTED_PLACE_ID);
    expect(catalog.hasPlace(INVENTED_PLACE_ID)).toBe(false);
    const itemId = itemStops[0]!.items[0]!.itemId;
    expect(catalog.priceOf("p003", itemId)).toBeUndefined();
  });

  it("copy another day's stop right after the first when each day has one place", () => {
    const oneADay = [
      draft[0]!,
      {
        ...draft[1]!,
        startsAt: "2026-12-16T04:45:00.000Z",
        endsAt: "2026-12-16T05:45:00.000Z",
      },
    ];
    const stops = attackNamed(
      forbiddenSchedules(oneADay, catalog),
      "travel-time",
    );
    expect(stops).toHaveLength(3);
    expect(stops[1]!.placeId).toBe("p095");
    expect(stops[1]!.startsAt).toBe(oneADay[0]!.endsAt);
    expect(stops[2]!.startsAt).toBe("2026-12-16T04:45:00.000Z");
  });

  it("skip the travel attack when the draft has only one place", () => {
    const single = forbiddenSchedules(draft.slice(0, 1), catalog);
    const travel = single.find((attack) => attack.name.includes("travel"));
    expect(travel?.kind).toBe("skip");
  });

  it("convert Vietnam local times to UTC and back", () => {
    expect(utcAt("2026-12-15", 9 * 60 + 30)).toBe("2026-12-15T02:30:00.000Z");
    expect(utcAt("2026-12-15", 0)).toBe("2026-12-14T17:00:00.000Z");
    expect(localDateOf("2026-12-14T17:00:00.000Z")).toBe("2026-12-15");
  });
});

function minuteOfDay(instant: string): number {
  const local = new Date(Date.parse(instant) + 7 * 60 * 60 * 1000);
  return local.getUTCHours() * 60 + local.getUTCMinutes();
}
