// The list operations behind the schedule editor.

import { describe, expect, it } from "vitest";
import {
  addStop,
  editable,
  moveStop,
  requestStops,
  type EditStop,
} from "../web/app/schedule.js";

const DATE = "2026-12-28";
const stop = (
  placeId: string,
  start: string,
  end: string,
  date = DATE,
): EditStop => ({
  placeId,
  date,
  start,
  end,
  items: [{ itemId: `${placeId}-m1`, qty: 1, forUserIds: [1] }],
});
const brief = (stops: readonly EditStop[]) =>
  stops.map(({ placeId, start, end }) => `${placeId} ${start}-${end}`);
const DAY = [
  stop("a", "09:00", "10:00"),
  stop("b", "11:00", "12:00"),
  stop("c", "13:00", "14:30"),
];

describe("moveStop", () => {
  it("moves the place and its items, and leaves the time slots", () => {
    const moved = moveStop(DAY, 2, 0);

    expect(brief(moved)).toEqual([
      "c 09:00-10:00",
      "a 11:00-12:00",
      "b 13:00-14:30",
    ]);
    expect(moved[0]!.items[0]!.itemId).toBe("c-m1");
  });

  it("makes the times follow the list when they had drifted apart", () => {
    const drifted = [DAY[2]!, DAY[0]!, DAY[1]!];

    expect(brief(moveStop(drifted, 0, 1))).toEqual([
      "a 09:00-10:00",
      "c 11:00-12:00",
      "b 13:00-14:30",
    ]);
  });

  it("changes nothing for the same place or one outside the list", () => {
    for (const [from, to] of [
      [1, 1],
      [0, 3],
      [-1, 0],
    ] as const) {
      expect(moveStop(DAY, from, to)).toEqual(DAY);
    }
  });
});

describe("addStop", () => {
  const day = { date: DATE, startTime: "08:30" };

  it("leaves time to get to the first visit, with an item for everyone", () => {
    expect(addStop([], day, "a", "a-m1", [1, 2])).toEqual([
      {
        placeId: "a",
        date: DATE,
        start: "09:00",
        end: "10:00",
        items: [{ itemId: "a-m1", qty: 1, forUserIds: [1, 2] }],
      },
    ]);
  });

  it("follows the last visit of that day, before the next day's", () => {
    const next = stop("z", "09:00", "10:00", "2026-12-29");

    const stops = addStop([...DAY, next], day, "d", undefined, [1]);

    expect(brief(stops)[3]).toBe("d 15:00-16:00");
    expect(stops.map(({ placeId }) => placeId)).toEqual([
      "a",
      "b",
      "c",
      "d",
      "z",
    ]);
  });

  it("never runs past midnight", () => {
    const late = [stop("a", "22:00", "24:00")];

    expect(brief(addStop(late, day, "b", undefined, [1]))[1]).toBe(
      "b 23:00-24:00",
    );
  });
});

describe("requestStops", () => {
  it("gives back the instants it was read from, midnight included", () => {
    const saved = [
      {
        placeId: "a",
        startsAt: "2026-12-28T01:30:00.000Z",
        endsAt: "2026-12-28T02:30:00.000Z",
        items: [{ itemId: "a-m1", qty: 2, forUserIds: [1, 2] }],
      },
      {
        placeId: "b",
        startsAt: "2026-12-28T15:00:00.000Z",
        endsAt: "2026-12-28T17:00:00.000Z",
        items: [],
      },
    ];

    expect(editable(saved)[1]).toMatchObject({ start: "22:00", end: "24:00" });
    expect(requestStops(editable(saved))).toEqual(saved);
  });

  it("does not fail on a time the user cleared", () => {
    expect(requestStops([stop("a", "", "10:00")])[0]!.startsAt).toBe("");
  });
});
