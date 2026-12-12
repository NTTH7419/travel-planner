import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  parseCatalog,
  loadCatalogFiles,
} from "../src/places/catalog.loader.js";
import { isCandidate } from "../src/places/catalog.model.js";
import type { OpeningHours } from "../src/places/catalog.model.js";
import {
  isOpenAt,
  isOpenThroughout,
  overlapsOpening,
} from "../src/places/opening-hours.js";
import { CatalogStore } from "../src/places/catalog.store.js";

const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
const rawPlaces: unknown = JSON.parse(
  readFileSync(new URL("../data/places.json", import.meta.url), "utf8"),
);
const rawMenus: unknown = JSON.parse(
  readFileSync(new URL("../data/menu_items.json", import.meta.url), "utf8"),
);
const rawMatrix: unknown = JSON.parse(
  readFileSync(
    new URL("../data/travel_time_matrix.json", import.meta.url),
    "utf8",
  ),
);

function clonedInput() {
  return {
    places: structuredClone(rawPlaces) as Record<string, unknown>[],
    menus: structuredClone(rawMenus) as Record<string, unknown>[],
    matrix: structuredClone(rawMatrix) as Record<string, unknown>,
  };
}

describe("published catalog import", () => {
  it("loads a complete catalog while preserving source IDs and directed matrix indexing", () => {
    const catalog = loadCatalogFiles(dataDir);
    expect(catalog.places).toHaveLength(150);
    expect(catalog.menuItems).toHaveLength(602);
    expect(catalog.matrix.placeIds).toHaveLength(150);
    expect(
      catalog.places.every((place) =>
        isCandidate(
          place,
          catalog.menuItems.filter((item) => item.placeId === place.id),
        ),
      ),
    ).toBe(true);

    const store = new CatalogStore(catalog);
    const p001 = store.place("p001");
    const p002 = store.place("p002");
    expect(p001?.id).toBe("p001");
    expect(p001).not.toHaveProperty("sourceId");
    expect(store.menuForPlace(p001!.id).map((item) => item.id)).toEqual([
      "p001-m1",
      "p001-m2",
      "p001-m3",
    ]);
    const from = catalog.matrix.placeIds.indexOf("p001");
    const to = catalog.matrix.placeIds.indexOf("p002");
    expect(store.travelTime(p001!.id, p002!.id)).toEqual({
      minutes: catalog.matrix.minutes[from]![to],
      distanceM: catalog.matrix.distanceM[from]![to],
    });
    expect(store.travelTime(p002!.id, p001!.id)?.minutes).toBe(
      catalog.matrix.minutes[to]![from],
    );
    expect(store.travelTime(p001!.id, "p999")).toBeUndefined();
    expect(store.priceOf(p001!.id, store.menuForPlace(p001!.id)[0]!.id)).toBe(
      60000,
    );
    expect(isOpenAt(p002!.openingHours, "mon", 9 * 60)).toBe(false);
    expect(isOpenAt(store.place("p053")!.openingHours, "sat", 30)).toBe(true);
  });

  it("resolves travel rows by matrix IDs, even when their order differs from places", () => {
    const input = clonedInput();
    const ids = input.matrix.place_ids as string[];
    [ids[0], ids[1]] = [ids[1]!, ids[0]!];
    const catalog = parseCatalog(input.places, input.menus, input.matrix);
    const store = new CatalogStore(catalog);
    const p001 = store.place("p001")!;
    const p002 = store.place("p002")!;
    expect(store.travelTime(p001.id, p002.id)?.minutes).toBe(
      catalog.matrix.minutes[1]![0],
    );
  });

  it("uses exact original IDs, ordinal menu order and isolated release data", () => {
    const input = clonedInput();
    input.places.reverse();
    input.menus.push({ ...input.menus[0]!, item_id: "p001-m10" });
    const store = new CatalogStore(
      parseCatalog(input.places, input.menus, input.matrix),
    );
    expect(store.allPlaces()[0]!.id).toBe("p001");
    expect(store.menuForPlace("p001").map((item) => item.id)).toEqual([
      "p001-m1",
      "p001-m10",
      "p001-m2",
      "p001-m3",
    ]);
    expect(store.hasPlace("p001")).toBe(true);
    for (const invalid of ["1", "P001", "p1", " p001"])
      expect(store.place(invalid)).toBeUndefined();
    // @ts-expect-error Catalog IDs are strings; runtime also must not coerce numbers.
    expect(store.place(1)).toBeUndefined();
    expect(store.priceOf("p002", "p001-m1")).toBeUndefined();
    expect(store.menuForPlace("p999")).toEqual([]);
    expect(store.travelTime("p001", "p001")).toEqual({
      minutes: 0,
      distanceM: 0,
    });
    const changed = clonedInput();
    changed.menus[0]!.price_vnd = 12345;
    const other = new CatalogStore(
      parseCatalog(changed.places, changed.menus, changed.matrix),
    );
    expect(other.priceOf("p001", "p001-m1")).toBe(12345);
    expect(store.priceOf("p001", "p001-m1")).toBe(60000);
  });

  it("does not retain mutable references to parsed input", () => {
    const input = clonedInput();
    const catalog = parseCatalog(input.places, input.menus, input.matrix);
    input.places[0]!.name = "changed outside";
    (
      (input.places[0]!.opening_hours as Record<string, unknown>)
        .mon as string[][]
    )[0]![0] = "12:00";
    expect(catalog.places[0]!.name).not.toBe("changed outside");
    expect(catalog.places[0]!.openingHours.mon[0]![0]).toBe("07:30");
    expect(Object.isFrozen(catalog.matrix.minutes[0])).toBe(true);
  });

  it("rejects missing required values, malformed periods and orphan menu items", () => {
    const missing = clonedInput();
    delete missing.places[0]!.ticket_price_vnd;
    expect(() =>
      parseCatalog(missing.places, missing.menus, missing.matrix),
    ).toThrow(/places\[0\]\.ticket_price_vnd/);

    const hours = clonedInput();
    (hours.places[0]!.opening_hours as Record<string, unknown>).mon = [
      ["11:00", "10:00"],
    ];
    expect(() => parseCatalog(hours.places, hours.menus, hours.matrix)).toThrow(
      /opening_hours\.mon/,
    );

    const orphan = clonedInput();
    orphan.menus[0]!.place_id = "p999";
    expect(() =>
      parseCatalog(orphan.places, orphan.menus, orphan.matrix),
    ).toThrow(/menu_items\[0\]\.place_id/);
  });

  it("rejects a repeated interest at its exact array position", () => {
    const input = clonedInput();
    input.places[0]!.interests = ["history", "history"];
    expect(() => parseCatalog(input.places, input.menus, input.matrix)).toThrow(
      /places\[0\]\.interests\[1\]: duplicate interest code history/,
    );
  });

  it("accepts unordered, nonoverlapping periods without changing their source order", () => {
    const input = clonedInput();
    (input.places[0]!.opening_hours as Record<string, unknown>).mon = [
      ["13:00", "17:00"],
      ["08:00", "11:30"],
    ];
    const catalog = parseCatalog(input.places, input.menus, input.matrix);
    expect(catalog.places[0]!.openingHours.mon).toEqual([
      ["13:00", "17:00"],
      ["08:00", "11:30"],
    ]);
    expect(
      (input.places[0]!.opening_hours as Record<string, unknown>).mon,
    ).toEqual([
      ["13:00", "17:00"],
      ["08:00", "11:30"],
    ]);
    expect(
      overlapsOpening(catalog.places[0]!.openingHours, "mon", 11 * 60, 14 * 60),
    ).toBe(true);
  });

  it("still rejects periods that overlap after sorting a copy", () => {
    const input = clonedInput();
    (input.places[0]!.opening_hours as Record<string, unknown>).mon = [
      ["13:00", "17:00"],
      ["08:00", "14:00"],
    ];
    expect(() => parseCatalog(input.places, input.menus, input.matrix)).toThrow(
      /places\[0\]\.opening_hours\.mon/,
    );
  });

  it("rejects duplicate IDs, absent menu and corrupt matrix rows", () => {
    const duplicate = clonedInput();
    duplicate.places[1]!.id = duplicate.places[0]!.id;
    expect(() =>
      parseCatalog(duplicate.places, duplicate.menus, duplicate.matrix),
    ).toThrow(/places\[1\]\.id/);

    const noMenu = clonedInput();
    noMenu.menus = noMenu.menus.filter((item) => item.place_id !== "p001");
    expect(() =>
      parseCatalog(noMenu.places, noMenu.menus, noMenu.matrix),
    ).toThrow(/p001.*menu/i);

    const matrix = clonedInput();
    (matrix.matrix.minutes as number[][])[0]!.pop();
    expect(() =>
      parseCatalog(matrix.places, matrix.menus, matrix.matrix),
    ).toThrow(/minutes\[0\]/);
  });
});

describe("opening hours", () => {
  const split: OpeningHours = {
    mon: [
      ["08:00", "11:30"],
      ["13:00", "17:00"],
    ],
    tue: [],
    wed: [],
    thu: [],
    fri: [],
    sat: [],
    sun: [],
  };
  const overnight: OpeningHours = {
    mon: [],
    tue: [],
    wed: [],
    thu: [],
    fri: [],
    sat: [],
    sun: [["22:00", "26:00"]],
  };

  it("uses positive overlap rather than requiring continuous opening", () => {
    expect(overlapsOpening(split, "mon", 11 * 60, 14 * 60)).toBe(true);
    expect(overlapsOpening(split, "mon", 11 * 60 + 30, 13 * 60)).toBe(false);
    expect(overlapsOpening(split, "mon", 16 * 60, 18 * 60)).toBe(true);
    expect(overlapsOpening(split, "mon", 17 * 60, 18 * 60)).toBe(false);
    expect(overlapsOpening(split, "mon", 10 * 60, 10 * 60)).toBe(false);
    expect(overlapsOpening(split, "mon", 0, 24 * 60)).toBe(true);
    expect(overlapsOpening(split, "tue", 0, 24 * 60)).toBe(false);
    expect(isOpenThroughout(split, "mon", 11 * 60, 14 * 60)).toBe(false);
    expect(isOpenThroughout(split, "mon", 8 * 60, 11 * 60 + 30)).toBe(true);
  });

  it("includes Sunday spillover on Monday and excludes closing endpoints", () => {
    expect(isOpenAt(overnight, "mon", 60)).toBe(true);
    expect(isOpenAt(overnight, "mon", 120)).toBe(false);
    expect(overlapsOpening(overnight, "mon", 0, 24 * 60)).toBe(true);
    expect(overlapsOpening(overnight, "mon", 120, 24 * 60)).toBe(false);
    expect(overlapsOpening(overnight, "sun", 23 * 60, 25 * 60)).toBe(true);
    expect(isOpenThroughout(overnight, "sun", 23 * 60, 25 * 60)).toBe(true);
  });

  it("keeps a defensive candidate gate for file and agent adapters", () => {
    expect(
      isCandidate({ ticketPriceVnd: 0, openingHours: split }, [
        { priceVnd: 0 },
      ]),
    ).toBe(true);
    expect(
      isCandidate({ ticketPriceVnd: null, openingHours: split }, [
        { priceVnd: 0 },
      ]),
    ).toBe(false);
    expect(isCandidate({ ticketPriceVnd: 0, openingHours: split }, [])).toBe(
      false,
    );
    expect(
      isCandidate({ ticketPriceVnd: 0, openingHours: { mon: [] } }, [
        { priceVnd: 0 },
      ]),
    ).toBe(false);
    const closed: OpeningHours = {
      mon: [],
      tue: [],
      wed: [],
      thu: [],
      fri: [],
      sat: [],
      sun: [],
    };
    expect(
      isCandidate({ ticketPriceVnd: 0, openingHours: closed }, [
        { priceVnd: 0 },
      ]),
    ).toBe(false);
  });
});
