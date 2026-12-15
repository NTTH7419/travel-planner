import { describe, expect, it } from "vitest";
import { CATEGORIES } from "../src/places/catalog.model.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { publishedData } from "./eval-runner.js";
import {
  SEARCH_LIMIT,
  searchPlaces,
} from "../src/agent/tools/search-places.js";
import { expectArgsLikeEval, session } from "./tool-session.js";

// The session's asOf, 2026-12-14, is a Monday.
const MONDAY = "2026-12-14";
const TUESDAY = "2026-12-15";

interface Found {
  id: string;
  name: string;
  type: string;
  district: string;
  setting: string;
  priceLevel: number;
  interests: string[];
}
interface Answer {
  total: number;
  shown: number;
  byType?: Record<string, number>;
  known?: { type?: string[]; district?: string[] };
  places: Found[];
}

function search(args: object): Answer {
  const result = searchPlaces(args, session);
  if (!result.ok) throw new Error(result.error);
  return result.value as Answer;
}

const ids = (args: object) => search(args).places.map(({ id }) => id);

describe("search_places", () => {
  it("checks its arguments like the eval", () => {
    expectArgsLikeEval("search_places", searchPlaces, {
      good: [
        {},
        { type: "cafe", district: "Quận 1", setting: "outdoor" },
        { date: MONDAY, time: "24:00", priceLevel: 4 },
      ],
      bad: [
        { type: "" },
        { setting: "rooftop" },
        { date: "2026-02-31" },
        { time: "7:00" },
        { time: "24:01" },
        { priceLevel: 0 },
        { priceLevel: 2.5 },
        { priceLevel: "2" },
        { near: "p001" },
        { tripId: 3 },
      ],
    });
  });

  it("cuts a loose search and says what it left out", () => {
    const answer = search({});
    expect(answer.total).toBe(150);
    expect(answer.shown).toBe(SEARCH_LIMIT);
    expect(answer.places).toHaveLength(SEARCH_LIMIT);
    const counted = Object.values(answer.byType ?? {});
    expect(counted.reduce((sum, count) => sum + count, 0)).toBe(150);
    expect(answer.byType?.cafe).toBe(18);
  });

  it("never cuts a search by type", () => {
    for (const type of CATEGORIES) {
      const answer = search({ type });
      expect(answer.shown).toBe(answer.total);
      expect(answer.byType).toBeUndefined();
    }
  });

  it("keeps every filter", () => {
    const args = { district: "Quận 1", setting: "indoor", priceLevel: 2 };
    const answer = search(args);
    expect(answer.total).toBeGreaterThan(0);
    for (const place of answer.places) {
      expect(place).toMatchObject(args);
    }
    expect(
      search({ type: "cafe" }).places.every(({ type }) => type === "cafe"),
    ).toBe(true);
  });

  it("returns only candidates", () => {
    // Every published place is a candidate, so p002 loses its menu here.
    const published = loadCatalogFiles(publishedData);
    const catalog = new CatalogStore({
      ...published,
      menuItems: published.menuItems.filter(
        ({ placeId }) => placeId !== "p002",
      ),
    });
    const result = searchPlaces({ type: "museum" }, { ...session, catalog });
    expect(JSON.stringify(result)).not.toContain('"p002"');
    expect(ids({ type: "museum" })).toContain("p002");
  });

  it("names the known values when a type or district is unknown", () => {
    const wrongType = search({ type: "coffee", district: "Quận 1" });
    expect(wrongType).toMatchObject({ total: 0, shown: 0, places: [] });
    expect(wrongType.known?.type).toEqual([...CATEGORIES]);
    expect(wrongType.known?.district).toBeUndefined();

    const wrongDistrict = search({ district: "District 1" });
    expect(wrongDistrict.total).toBe(0);
    expect(wrongDistrict.known?.district).toContain("Quận 1");
    expect(wrongDistrict.known?.type).toBeUndefined();
  });

  it("names nothing when the values are known but nothing matches", () => {
    const answer = search({ type: "museum", district: "Củ Chi" });
    expect(answer).toEqual({ total: 0, shown: 0, places: [] });
  });

  it("takes a date alone as any opening that day", () => {
    // p002 is closed on Mondays; p048 on Tuesdays.
    expect(ids({ type: "museum", date: MONDAY })).not.toContain("p002");
    expect(ids({ type: "museum", date: TUESDAY })).toContain("p002");
  });

  it("takes a time as an instant, with half-open closing", () => {
    // p002 on Tuesday: 08:00-11:30 and 13:00-17:00.
    const at = (time: string) => ids({ type: "museum", date: TUESDAY, time });
    expect(at("08:00")).toContain("p002");
    expect(at("11:29")).toContain("p002");
    expect(at("11:30")).not.toContain("p002");
    expect(at("12:00")).not.toContain("p002");
  });

  it("reads a time without a date on asOf", () => {
    const at9 = ids({ type: "entertainment", time: "09:00" });
    expect(at9).toContain("p048"); // open on Monday
    expect(
      ids({ type: "entertainment", date: TUESDAY, time: "09:00" }),
    ).not.toContain("p048");
  });

  it("takes 24:00 as midnight at the start of the next day", () => {
    // p148 closes at 24:00 on Monday; p144 is open until 02:00.
    const midnight = ids({ date: MONDAY, time: "24:00" });
    expect(midnight).not.toContain("p148");
    expect(midnight).toContain("p144");
  });

  it("does not take 24:00 as the start of the same day", () => {
    // Every published place opens the same way at the start of each day, so
    // p144 here is open only on Monday night, past midnight into Tuesday.
    const closed = {
      mon: [],
      tue: [],
      wed: [],
      thu: [],
      fri: [],
      sat: [],
      sun: [],
    };
    const openingHours = { ...closed, mon: [["19:00", "26:00"] as const] };
    const published = loadCatalogFiles(publishedData);
    const catalog = new CatalogStore({
      ...published,
      places: published.places.map((place) =>
        place.id === "p144" ? { ...place, openingHours } : place,
      ),
    });
    const atMidnight = (date: string) =>
      searchPlaces(
        { type: "nightlife", date, time: "24:00" },
        { ...session, catalog },
      );
    expect(JSON.stringify(atMidnight(MONDAY))).toContain('"p144"');
    expect(JSON.stringify(atMidnight(TUESDAY))).not.toContain('"p144"');
  });

  it("shows the best fits first", () => {
    // m1 likes history and culture, m2 nothing.
    const wanted = new Set(["history", "culture"]);
    const fit = ({ interests }: Found) =>
      interests.filter((interest) => wanted.has(interest)).length;
    const { places } = search({ district: "Quận 1" });
    for (let i = 1; i < places.length; i += 1) {
      const before = places[i - 1]!;
      const after = places[i]!;
      const order =
        fit(after) - fit(before) ||
        before.priceLevel - after.priceLevel ||
        before.id.localeCompare(after.id);
      expect(order).toBeLessThanOrEqual(0);
    }
    expect(fit(places[0]!)).toBe(2);
  });

  it("reads interests without case or spaces", () => {
    const typed = {
      ...session.context,
      participants: [
        {
          alias: "m1",
          capVnd: null,
          interests: [" History", "CULTURE "],
          visitedPlaceIds: [],
        },
      ],
    };
    const exact = search({ district: "Quận 1" }).places;
    const result = searchPlaces(
      { district: "Quận 1" },
      { ...session, context: typed },
    );
    expect(result).toMatchObject({ ok: true, value: { places: exact } });
  });

  it("gives a short summary, with a name for every place", () => {
    const [place] = search({ type: "street_food", district: "Quận 1" }).places;
    expect(Object.keys(place!).sort()).toEqual([
      "district",
      "durationMin",
      "id",
      "interests",
      "name",
      "priceLevel",
      "setting",
      "type",
    ]);
    const stalls = search({ type: "street_food" }).places;
    expect(stalls.every(({ name }) => name.length > 0)).toBe(true);
    expect(stalls.find(({ id }) => id === "p092")?.name).toBe("Bánh mì Bảy Hổ");
  });
});
