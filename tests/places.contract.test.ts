// Contract tests for GET /v1/places, /v1/places/filters and
// /v1/places/{placeId}. Expectations come from docs/contract/places.md and the
// published files in data/, never from src/: the app is reached only through
// createApp() and app.inject.

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { PROBLEM_TYPE_BASE } from "./helpers.js";

interface PublishedPlace {
  id: string;
  name: string;
  name_en: string | null;
  category: string;
  category_vi: string;
  district: string;
  ticket_price_vnd: number;
  price_level: number;
  opening_hours: Record<string, [string, string][]>;
}
interface PublishedMenuItem {
  item_id: string;
  place_id: string;
  name: string;
  kind: string;
  price_vnd: number;
}

const read = (file: string): unknown =>
  JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), "utf8"));
const PLACES = read("places.json") as PublishedPlace[];
const MENU = read("menu_items.json") as PublishedMenuItem[];
const ALL_IDS = PLACES.map((place) => place.id).sort(ordinal);

const FIXTURE_VERSION = {
  id: 1,
  label: "places-checked-2026-11-24",
  publisherVersion: null,
  checkedAt: "2026-11-24",
};

function ordinal(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left), Buffer.from(right));
}

const app = createApp();

async function get(url: string, token: string | null = "user-1") {
  const response = await app.inject({
    url,
    headers: token === null ? {} : { authorization: `Bearer ${token}` },
  });
  return {
    status: response.statusCode,
    contentType: response.headers["content-type"],
    headers: response.headers,
    body: response.json() as Record<string, unknown> & {
      items: Record<string, unknown>[];
    },
  };
}

function expectProblem(
  response: Awaited<ReturnType<typeof get>>,
  slug: string,
  status: number,
) {
  expect(response.status).toBe(status);
  expect(response.contentType).toMatch(/^application\/problem\+json/);
  expect(response.body.type).toBe(PROBLEM_TYPE_BASE + slug);
  expect(response.body.status).toBe(status);
}

function expectOk(response: Awaited<ReturnType<typeof get>>) {
  expect(response.status).toBe(200);
  expect(response.contentType).toMatch(/^application\/json/);
}

function pointers(response: Awaited<ReturnType<typeof get>>): string[] {
  return (response.body.errors as { pointer: string }[])
    .map((error) => error.pointer)
    .sort();
}

// Every matching ID, in response order, across all pages.
async function searchIds(query: string): Promise<string[]> {
  const ids: string[] = [];
  for (let page = 1; ; page += 1) {
    const separator = query ? "&" : "";
    const response = await get(
      `/v1/places?${query}${separator}pageSize=50&page=${page}`,
    );
    expectOk(response);
    ids.push(...response.body.items.map((item) => item.id as string));
    if (ids.length >= (response.body.total as number)) return ids;
  }
}

// The contract's weekly interpretation (section 4.1), written from the text.
const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const minute = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
function overlaps(
  place: PublishedPlace,
  weekday: string,
  from: string,
  to: string,
) {
  const day = DAYS.indexOf(weekday);
  const qStart = day * 1440 + minute(from);
  let qEnd = day * 1440 + minute(to);
  if (qEnd < qStart) qEnd += 1440;
  return DAYS.some((name, index) =>
    place.opening_hours[name]!.some(([open, close]) =>
      [-10080, 0, 10080].some((shift) => {
        const pStart = index * 1440 + minute(open) + shift;
        const pEnd = index * 1440 + minute(close) + shift;
        return Math.max(qStart, pStart) < Math.min(qEnd, pEnd);
      }),
    ),
  );
}
const fold = (text: string) =>
  text
    .normalize("NFC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d");

describe("authentication comes first", () => {
  const urls = [
    "/v1/places?priceLevel=9",
    "/v1/places/filters?datasetVersionId=0",
    "/v1/places/p001?datasetVersionId=abc",
    "/v1/places/NOT-A-PLACE",
  ];
  for (const url of urls) {
    it(`401 without a token: ${url}`, async () => {
      const response = await get(url, null);
      expectProblem(response, "unauthenticated", 401);
      expect(response.headers["www-authenticate"]).toBe("Bearer");
    });
    it(`401 with an unknown token: ${url}`, async () => {
      expectProblem(await get(url, "nobody"), "unauthenticated", 401);
    });
  }
});

describe("GET /v1/places pagination and order", () => {
  it("defaults to page 1 of 20 in exact ID order, with the fixture release", async () => {
    const response = await get("/v1/places");
    expectOk(response);
    expect(response.body.page).toBe(1);
    expect(response.body.pageSize).toBe(20);
    expect(response.body.total).toBe(150);
    expect(response.body.datasetVersion).toEqual(FIXTURE_VERSION);
    expect(response.body.items.map((item) => item.id)).toEqual(
      ALL_IDS.slice(0, 20),
    );
  });

  it("returns every place once across pages", async () => {
    expect(await searchIds("")).toEqual(ALL_IDS);
  });

  it("answers an empty match with the contract's example body", async () => {
    const response = await get("/v1/places?q=__no_place_matches_this__");
    expectOk(response);
    expect(response.body).toEqual({
      items: [],
      page: 1,
      pageSize: 20,
      total: 0,
      datasetVersion: FIXTURE_VERSION,
    });
  });

  it("answers a page beyond the last with no items", async () => {
    const response = await get("/v1/places?page=99&pageSize=50");
    expectOk(response);
    expect(response.body.items).toEqual([]);
    expect(response.body.total).toBe(150);
    expect(response.body.page).toBe(99);
  });

  it("returns complete summaries with string IDs and no sourceId", async () => {
    const response = await get("/v1/places?pageSize=1");
    const item = response.body.items[0]!;
    expect(Object.keys(item).sort()).toEqual(
      [
        "id",
        "name",
        "nameEn",
        "category",
        "categoryVi",
        "district",
        "address",
        "lat",
        "lon",
        "coordPrecision",
        "indoorOutdoor",
        "ticketPriceVnd",
        "priceLevel",
        "typicalDurationMin",
        "menuItemCount",
        "thumbnail",
      ].sort(),
    );
    expect(item.id).toBe("p001");
    expect(item.menuItemCount).toBe(
      MENU.filter((entry) => entry.place_id === "p001").length,
    );
    expect(item.thumbnail).toBeNull();
  });
});

describe("GET /v1/places filters", () => {
  it("filters by category", async () => {
    expect(await searchIds("category=cafe")).toEqual(
      ALL_IDS.filter(
        (id) => PLACES.find((place) => place.id === id)!.category === "cafe",
      ),
    );
  });

  it("filters by exact district after trimming and NFC", async () => {
    const expected = PLACES.filter((place) => place.district === "Quận 3")
      .map((place) => place.id)
      .sort(ordinal);
    const decomposed = encodeURIComponent("  Quận 3 ".normalize("NFD"));
    expect(await searchIds(`district=${decomposed}`)).toEqual(expected);
    expect(await searchIds(`district=${encodeURIComponent("Quận")}`)).toEqual(
      [],
    );
  });

  it("filters by price level", async () => {
    expect(await searchIds("priceLevel=4")).toEqual(
      PLACES.filter((place) => place.price_level === 4)
        .map((place) => place.id)
        .sort(ordinal),
    );
  });

  it("matches either name, folding case and accents", async () => {
    const target = PLACES.find((place) => place.id === "p001")!;
    const word = fold(target.name).split(" ")[0]!.toUpperCase();
    const expected = PLACES.filter(
      (place) =>
        fold(place.name).includes(fold(word)) ||
        (place.name_en !== null && fold(place.name_en).includes(fold(word))),
    )
      .map((place) => place.id)
      .sort(ordinal);
    expect(expected).toContain("p001");
    expect(await searchIds(`q=${encodeURIComponent(word)}`)).toEqual(expected);
  });

  it("maps đ to d in names and queries", async () => {
    const withD = PLACES.find((place) => /đ/i.test(place.name))!;
    const fragment = fold(withD.name).slice(0, 6);
    const ids = await searchIds(`q=${encodeURIComponent(fragment)}`);
    expect(ids).toContain(withD.id);
  });

  it("treats a whitespace-only q as no name filter", async () => {
    expect((await get("/v1/places?q=%20%20")).body.total).toBe(150);
  });

  it("applies inclusive and one-sided ticket bounds, zero included", async () => {
    const free = PLACES.filter((place) => place.ticket_price_vnd === 0)
      .map((place) => place.id)
      .sort(ordinal);
    expect(await searchIds("maxTicketPriceVnd=0")).toEqual(free);
    expect(
      await searchIds("minTicketPriceVnd=1600000&maxTicketPriceVnd=1600000"),
    ).toEqual(
      PLACES.filter((place) => place.ticket_price_vnd === 1_600_000).map(
        (place) => place.id,
      ),
    );
    expect(await searchIds("minTicketPriceVnd=1")).toEqual(
      ALL_IDS.filter((id) => !free.includes(id)),
    );
  });

  it("requires one menu item inside both menu bounds", async () => {
    const expected = (min: number, max: number) =>
      ALL_IDS.filter((id) =>
        MENU.some(
          (item) =>
            item.place_id === id &&
            item.price_vnd >= min &&
            item.price_vnd <= max,
        ),
      );
    expect(
      await searchIds("minMenuPriceVnd=50000&maxMenuPriceVnd=60000"),
    ).toEqual(expected(50_000, 60_000));
    // Some place spans the range with its extrema yet has no item inside it.
    const spanning = ALL_IDS.find((id) => {
      const prices = MENU.filter((item) => item.place_id === id).map(
        (item) => item.price_vnd,
      );
      return (
        Math.min(...prices) < 50_000 &&
        Math.max(...prices) > 60_000 &&
        !prices.some((price) => price >= 50_000 && price <= 60_000)
      );
    });
    expect(spanning).toBeDefined();
    expect(expected(50_000, 60_000)).not.toContain(spanning);
  });

  it("combines filters with AND", async () => {
    const expected = PLACES.filter(
      (place) =>
        place.category === "museum" &&
        place.district === "Quận 1" &&
        place.price_level === 1 &&
        overlaps(place, "tue", "11:00", "14:00"),
    )
      .map((place) => place.id)
      .sort(ordinal);
    expect(expected.length).toBeGreaterThan(0);
    expect(
      await searchIds(
        `category=museum&district=${encodeURIComponent("Quận 1")}&priceLevel=1&openWeekday=tue&openFrom=11:00&openTo=14:00`,
      ),
    ).toEqual(expected);
  });

  it("ignores unknown query parameters", async () => {
    const response = await get("/v1/places?colour=blue&pageSize=3");
    expectOk(response);
    expect(response.body.total).toBe(150);
  });
});

describe("GET /v1/places opening-time overlap", () => {
  const open = (weekday: string, from: string, to: string) =>
    searchIds(`openWeekday=${weekday}&openFrom=${from}&openTo=${to}`);

  // p002: Tuesday 08:00-11:30 and 13:00-17:00, closed Monday.
  it.each([
    ["11:00", "14:00", true],
    ["11:30", "13:00", false],
    ["12:00", "12:59", false],
    ["16:00", "18:00", true],
    ["17:00", "18:00", false],
    ["00:00", "24:00", true],
  ])("p002 on Tuesday %s-%s matches: %s", async (from, to, matches) => {
    expect((await open("tue", from, to)).includes("p002")).toBe(matches);
  });

  it("excludes a place whose midday break covers the whole query", async () => {
    // A place closed 11:30-13:00 must not appear for Saturday 12:30-12:45.
    const ids = await open("sat", "12:30", "12:45");
    expect(ids).not.toContain("p002");
    expect(ids).toEqual(
      ALL_IDS.filter((id) =>
        overlaps(
          PLACES.find((place) => place.id === id)!,
          "sat",
          "12:30",
          "12:45",
        ),
      ),
    );
  });

  it("excludes p002 for all of closed Monday, with no Sunday spillover", async () => {
    expect(await open("mon", "00:00", "24:00")).not.toContain("p002");
  });

  it("includes Sunday's period to 25:00 on Monday 00:00-00:30 (p053)", async () => {
    expect(await open("mon", "00:00", "00:30")).toContain("p053");
  });

  it("wraps Sunday's period to 26:00 into Monday early morning (p098)", async () => {
    const ids = await open("mon", "01:00", "01:30");
    expect(ids).toContain("p098");
    expect(await open("mon", "02:00", "03:00")).not.toContain("p098");
  });

  it("ends an overnight query on the next weekday", async () => {
    // Sunday 23:00 to Monday 01:00 overlaps p098 (14:00-26:00 every day).
    const ids = await open("sun", "23:00", "01:00");
    expect(ids).toContain("p098");
    expect(ids).toEqual(
      ALL_IDS.filter((id) =>
        overlaps(
          PLACES.find((place) => place.id === id)!,
          "sun",
          "23:00",
          "01:00",
        ),
      ),
    );
  });

  it.each([
    ["mon", "00:00", "24:00"],
    ["sat", "12:00", "13:30"],
    ["wed", "06:00", "07:00"],
    ["fri", "22:00", "03:00"],
  ])("matches the weekly overlap rule for %s %s-%s", async (day, from, to) => {
    expect(await open(day, from, to)).toEqual(
      ALL_IDS.filter((id) =>
        overlaps(
          PLACES.find((place) => place.id === id)!,
          day,
          from,
          to,
        ),
      ),
    );
  });
});

describe("GET /v1/places validation", () => {
  it("reports every problem with query pointers (contract example)", async () => {
    const response = await get("/v1/places?priceLevel=5&pageSize=0");
    expectProblem(response, "validation", 400);
    expect(pointers(response)).toEqual([
      "/query/pageSize",
      "/query/priceLevel",
    ]);
  });

  it.each([
    ["category=Cafe", "/query/category"],
    ["category=", "/query/category"],
    ["district=", "/query/district"],
    ["district=%20", "/query/district"],
    [`district=${"x".repeat(101)}`, "/query/district"],
    [`q=${"x".repeat(201)}`, "/query/q"],
    ["priceLevel=0", "/query/priceLevel"],
    ["priceLevel=01", "/query/priceLevel"],
    ["priceLevel=1.0", "/query/priceLevel"],
    ["minTicketPriceVnd=-1", "/query/minTicketPriceVnd"],
    ["maxTicketPriceVnd=00", "/query/maxTicketPriceVnd"],
    ["minMenuPriceVnd=1e3", "/query/minMenuPriceVnd"],
    ["maxMenuPriceVnd=2147483648", "/query/maxMenuPriceVnd"],
    ["page=0", "/query/page"],
    ["page=2147483648", "/query/page"],
    ["pageSize=51", "/query/pageSize"],
    ["pageSize=+5", "/query/pageSize"],
    ["datasetVersionId=0", "/query/datasetVersionId"],
    ["datasetVersionId=", "/query/datasetVersionId"],
    ["priceLevel=1&priceLevel=1", "/query/priceLevel"],
  ])("rejects %s", async (query, pointer) => {
    const response = await get(`/v1/places?${query}`);
    expectProblem(response, "validation", 400);
    expect(pointers(response)).toEqual([pointer]);
  });

  it("accepts q of exactly 200 code points", async () => {
    expectOk(await get(`/v1/places?q=${encodeURIComponent("ệ".repeat(200))}`));
  });

  it("reports inverted price pairs at their maximum", async () => {
    const response = await get(
      "/v1/places?minTicketPriceVnd=10&maxTicketPriceVnd=9&minMenuPriceVnd=5&maxMenuPriceVnd=4",
    );
    expectProblem(response, "validation", 400);
    expect(pointers(response)).toEqual([
      "/query/maxMenuPriceVnd",
      "/query/maxTicketPriceVnd",
    ]);
  });

  it("does not compare a pair when one bound is invalid", async () => {
    const response = await get(
      "/v1/places?minTicketPriceVnd=x&maxTicketPriceVnd=9",
    );
    expect(pointers(response)).toEqual(["/query/minTicketPriceVnd"]);
  });

  it("names every missing member of the opening triple", async () => {
    const response = await get("/v1/places?openFrom=10:00");
    expectProblem(response, "validation", 400);
    expect(pointers(response)).toEqual(["/query/openTo", "/query/openWeekday"]);
  });

  it.each([
    ["openWeekday=Mon&openFrom=10:00&openTo=11:00", "/query/openWeekday"],
    ["openWeekday=mon&openFrom=24:00&openTo=11:00", "/query/openFrom"],
    ["openWeekday=mon&openFrom=9:00&openTo=11:00", "/query/openFrom"],
    ["openWeekday=mon&openFrom=10:00&openTo=24:01", "/query/openTo"],
    ["openWeekday=mon&openFrom=10:60&openTo=11:00", "/query/openFrom"],
    ["openWeekday=mon&openFrom=10:00&openTo=10:00", "/query/openTo"],
  ])("rejects the opening triple %s", async (query, pointer) => {
    const response = await get(`/v1/places?${query}`);
    expectProblem(response, "validation", 400);
    expect(pointers(response)).toEqual([pointer]);
  });

  it("reports several parameters in one response", async () => {
    const response = await get(
      "/v1/places?category=x&priceLevel=9&openWeekday=xyz&page=0",
    );
    expect(pointers(response)).toEqual([
      "/query/category",
      "/query/openFrom",
      "/query/openTo",
      "/query/openWeekday",
      "/query/page",
      "/query/priceLevel",
    ]);
  });

  it("validates before resolving the release", async () => {
    expectProblem(
      await get("/v1/places?datasetVersionId=2147483647&priceLevel=9"),
      "validation",
      400,
    );
  });

  it("answers an absent dataset version with 404", async () => {
    const response = await get("/v1/places?datasetVersionId=2147483647");
    expectProblem(response, "not-found", 404);
    expect(response.body.detail).toBe("No such dataset version");
  });

  it("accepts the fixture release explicitly", async () => {
    const response = await get("/v1/places?datasetVersionId=1&pageSize=1");
    expectOk(response);
    expect(response.body.datasetVersion).toEqual(FIXTURE_VERSION);
  });
});

describe("GET /v1/places/filters", () => {
  it("describes the entire fixture release", async () => {
    const response = await get("/v1/places/filters");
    expectOk(response);
    const categories = [...new Set(PLACES.map((place) => place.category))]
      .sort()
      .map((value) => ({
        value,
        label: PLACES.find((place) => place.category === value)!.category_vi,
      }));
    const districts = [
      ...new Set(PLACES.map((place) => place.district.normalize("NFC"))),
    ].sort(ordinal);
    expect(response.body).toEqual({
      datasetVersion: FIXTURE_VERSION,
      categories,
      districts,
      priceLevels: [1, 2, 3, 4],
      ticketPriceBounds: { minVnd: 0, maxVnd: 1_600_000 },
      menuPriceBounds: { minVnd: 0, maxVnd: 1_800_000 },
      weekdays: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      timeZone: "Asia/Ho_Chi_Minh",
      timeRange: {
        fromMin: "00:00",
        fromMax: "23:59",
        toMin: "00:00",
        toMax: "24:00",
        stepMinutes: 1,
        match: "overlap",
      },
    });
    expect(categories).toHaveLength(12);
    expect(districts).toHaveLength(20);
  });

  it("ignores search filters", async () => {
    const all = await get("/v1/places/filters");
    const filtered = await get("/v1/places/filters?category=cafe&priceLevel=9");
    expect(filtered.body).toEqual(all.body);
  });

  it("validates datasetVersionId", async () => {
    const response = await get("/v1/places/filters?datasetVersionId=x");
    expectProblem(response, "validation", 400);
    expect(pointers(response)).toEqual(["/query/datasetVersionId"]);
    expectProblem(
      await get("/v1/places/filters?datasetVersionId=2147483647"),
      "not-found",
      404,
    );
  });
});

describe("GET /v1/places/{placeId}", () => {
  it("returns p001 with its complete menu in ordinal order", async () => {
    const response = await get("/v1/places/p001");
    expectOk(response);
    const body = response.body;
    expect(body.id).toBe("p001");
    expect(body.datasetVersion).toEqual(FIXTURE_VERSION);
    expect(body.photos).toEqual([]);
    expect(body.thumbnail).toBeNull();
    expect(body).not.toHaveProperty("sourceId");
    const menu = MENU.filter((item) => item.place_id === "p001")
      .sort((left, right) => ordinal(left.item_id, right.item_id))
      .map((item) => ({
        itemId: item.item_id,
        name: item.name,
        kind: item.kind,
        priceVnd: item.price_vnd,
      }));
    expect(body.menu).toEqual(menu);
    expect(body.menuItemCount).toBe(menu.length);
    for (const field of [
      "description",
      "openingHours",
      "openingHoursNote",
      "interests",
      "sources",
    ])
      expect(body).toHaveProperty(field);
    expect((body.sources as unknown[]).length).toBeGreaterThan(0);
  });

  it("preserves every period and extended closing hours", async () => {
    const p002 = await get("/v1/places/p002");
    expect(p002.body.openingHours).toEqual(
      PLACES.find((place) => place.id === "p002")!.opening_hours,
    );
    const p098 = await get("/v1/places/p098");
    expect(p098.body.openingHours).toEqual(
      PLACES.find((place) => place.id === "p098")!.opening_hours,
    );
  });

  it("keeps one-item menus and null optional fields", async () => {
    const oneItem = await get("/v1/places/p005");
    expect(oneItem.body.menu).toHaveLength(1);
    const noEnglish = await get("/v1/places/p092");
    expect(noEnglish.body.nameEn).toBeNull();
  });

  it.each(["p999", "P001", "1", "p1", "p001%20", "filters2"])(
    "answers %s with 404 No such place",
    async (id) => {
      const response = await get(`/v1/places/${id}`);
      expectProblem(response, "not-found", 404);
      expect(response.body.detail).toBe("No such place");
    },
  );

  it("validates datasetVersionId before looking up the place", async () => {
    const malformed = await get("/v1/places/p999?datasetVersionId=-1");
    expectProblem(malformed, "validation", 400);
    expect(pointers(malformed)).toEqual(["/query/datasetVersionId"]);
    const repeated = await get(
      "/v1/places/p001?datasetVersionId=1&datasetVersionId=1",
    );
    expectProblem(repeated, "validation", 400);
    const absent = await get("/v1/places/p001?datasetVersionId=2147483647");
    expectProblem(absent, "not-found", 404);
    expect(absent.body.detail).toBe("No such dataset version");
  });

  it("ignores unknown query fields", async () => {
    expectOk(await get("/v1/places/p001?category=xyz&datasetVersionId=1"));
  });
});

describe("app instances", () => {
  it("each createApp() serves the catalog on its own", async () => {
    const other = createApp();
    const response = await other.inject({
      url: "/v1/places?pageSize=1",
      headers: { authorization: "Bearer user-2" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ total: 150 });
  });
});
