// The Places API on PostgreSQL, through the app the deployment runs. PGlite
// is an embedded PostgreSQL, so this stays offline. Two ready releases share
// p001 with different values to catch cross-release lookups (contract §6).

import { createHash } from "node:crypto";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  transaction,
  type Database,
  type SqlSession,
} from "../src/database/database.js";
import { migrate } from "../src/database/migrations.js";
import { createDeployedApp } from "../src/deployed-app.js";
import {
  activateCatalog,
  importCatalog,
} from "../src/places/catalog.importer.js";
import { importCatalogPhotos } from "../src/places/catalog.photos.js";
import { catalogManifest } from "../src/places/catalog.release.js";
import { PROBLEM_TYPE_BASE } from "./helpers.js";

const API_ROLE = "travel_planner_api";
const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
const postgres = new PGlite();
const session: SqlSession = {
  query: async <Row extends object>(sql: string, values?: unknown[]) => ({
    rows: (await postgres.query<Row>(sql, values)).rows,
  }),
  execute: async (sql) => {
    await postgres.exec(sql);
  },
};
let turn: Promise<unknown> = Promise.resolve();
const database: Database = {
  use: (work) => {
    const result = turn.then(() => work(session));
    turn = result.catch(() => undefined);
    return result;
  },
  transaction: (work) => database.use((db) => transaction(db, () => work(db))),
};

// A changed copy in a temporary folder; the published files stay untouched.
const temporary = mkdtempSync(join(tmpdir(), "travel-places-test-"));
const changedDir = join(temporary, "catalog");
cpSync(dataDir, changedDir, { recursive: true });
writeFileSync(join(changedDir, "README.md"), "A second checked release\n");
const changedMenu = JSON.parse(
  readFileSync(join(changedDir, "menu_items.json"), "utf8"),
) as { item_id: string; price_vnd: number }[];
const p001m1 = changedMenu.find((item) => item.item_id === "p001-m1")!;
const ORIGINAL_PRICE = p001m1.price_vnd;
p001m1.price_vnd = 12345;
writeFileSync(join(changedDir, "menu_items.json"), JSON.stringify(changedMenu));
const changedManifest = structuredClone(catalogManifest);
changedManifest.label = "Second release for tests";
for (const file of ["README.md", "menu_items.json"] as const)
  changedManifest.fileHashes[file] = createHash("sha256")
    .update(readFileSync(join(changedDir, file)))
    .digest("hex");

let first = 0;
let second = 0;
let importing = 0;

beforeAll(async () => {
  await session.execute(`CREATE ROLE ${API_ROLE}`);
  await migrate(session);
  const privileges = await session.query(
    `SELECT has_table_privilege($1, 'travel_planner.commons_place_photos', 'SELECT') AS can_read,
            has_table_privilege($1, 'travel_planner.commons_place_photos', 'INSERT') AS can_insert`,
    [API_ROLE],
  );
  expect(privileges.rows).toEqual([{ can_read: true, can_insert: false }]);
  // docs/catalog-import.md: the API login reads every catalog table.
  await session.execute(
    `GRANT USAGE ON SCHEMA travel_planner TO ${API_ROLE};
     GRANT SELECT ON ALL TABLES IN SCHEMA travel_planner TO ${API_ROLE};`,
  );
  first = (await importCatalog(session, dataDir, { activate: true }))
    .datasetVersionId;
  second = (
    await importCatalog(session, changedDir, { manifest: changedManifest })
  ).datasetVersionId;
  const { rows } = await session.query<{ id: number }>(
    `INSERT INTO travel_planner.dataset_versions
       (label, checked_at, manifest_sha256, file_hashes, matrix_metadata)
     VALUES ('still importing', '2026-12-01', $1, '{}', '{}') RETURNING id`,
    ["f".repeat(64)],
  );
  importing = rows[0]!.id;
  await session.execute(`SET ROLE ${API_ROLE}`);
}, 120_000);

afterAll(async () => {
  await postgres.close();
  rmSync(temporary, { recursive: true, force: true });
});

const app = createDeployedApp({
  database,
  verifyToken: (token) =>
    Promise.resolve(
      token === "user-1" ? "00000000-0000-4000-8000-000000000001" : undefined,
    ),
});

async function get(url: string) {
  const response = await app.inject({
    url,
    headers: { authorization: "Bearer user-1" },
  });
  return {
    status: response.statusCode,
    contentType: response.headers["content-type"],
    body: response.json() as Record<string, unknown>,
  };
}

const priceOfFirstItem = (body: Record<string, unknown>) =>
  (body.menu as { itemId: string; priceVnd: number }[]).find(
    (item) => item.itemId === "p001-m1",
  )!.priceVnd;

describe("Places API on PostgreSQL", () => {
  it("serves the active release when no version is given", async () => {
    const response = await get("/v1/places/p001");
    expect(response.status).toBe(200);
    expect(response.body.datasetVersion).toMatchObject({
      id: first,
      checkedAt: "2026-11-24",
      publisherVersion: null,
    });
    expect(priceOfFirstItem(response.body)).toBe(ORIGINAL_PRICE);
  });

  it("keeps each release's values for the same place ID", async () => {
    const pinned = await get(`/v1/places/p001?datasetVersionId=${second}`);
    expect(pinned.status).toBe(200);
    expect(pinned.body.datasetVersion).toMatchObject({
      id: second,
      label: "Second release for tests",
    });
    expect(priceOfFirstItem(pinned.body)).toBe(12345);
    const original = await get(`/v1/places/p001?datasetVersionId=${first}`);
    expect(priceOfFirstItem(original.body)).toBe(ORIGINAL_PRICE);
  });

  it("filters menu prices within the chosen release only", async () => {
    const query = "minMenuPriceVnd=12345&maxMenuPriceVnd=12345";
    const inSecond = await get(
      `/v1/places?${query}&datasetVersionId=${second}`,
    );
    expect(
      (inSecond.body.items as { id: string }[]).map((item) => item.id),
    ).toContain("p001");
    const inFirst = await get(`/v1/places?${query}`);
    expect(
      (inFirst.body.items as { id: string }[]).map((item) => item.id),
    ).not.toContain("p001");
  });

  it("answers a release that is still importing like an absent one", async () => {
    for (const url of [
      `/v1/places?datasetVersionId=${importing}`,
      `/v1/places/filters?datasetVersionId=${importing}`,
      `/v1/places/p001?datasetVersionId=${importing}`,
    ]) {
      const response = await get(url);
      expect(response.status).toBe(404);
      expect(response.contentType).toMatch(/^application\/problem\+json/);
      expect(response.body.type).toBe(PROBLEM_TYPE_BASE + "not-found");
      expect(response.body.detail).toBe("No such dataset version");
    }
  });

  it("gives the same places, hours, menus and filters as the file fixture", async () => {
    const memory = createApp();
    const fromFiles = async (url: string) =>
      (
        await memory.inject({
          url,
          headers: { authorization: "Bearer user-1" },
        })
      ).json() as Record<string, unknown>;
    // Release IDs and labels differ between the two stores by design.
    const strip = (body: Record<string, unknown>) => {
      const rest = { ...body };
      delete rest.datasetVersion;
      return rest;
    };
    for (const id of ["p001", "p002", "p005", "p053", "p092", "p098", "p150"]) {
      const db = strip((await get(`/v1/places/${id}`)).body);
      const files = strip(await fromFiles(`/v1/places/${id}`));
      // PostgreSQL stores interests as a set; compare them as sets.
      expect({
        ...db,
        interests: [...(db.interests as string[])].sort(),
      }).toEqual({
        ...files,
        interests: [...(files.interests as string[])].sort(),
      });
    }
    for (const url of [
      "/v1/places/filters",
      "/v1/places?openWeekday=sat&openFrom=12:00&openTo=13:30&pageSize=50",
      "/v1/places?openWeekday=sun&openFrom=23:00&openTo=02:00&pageSize=50",
      `/v1/places?q=ch%E1%BB%A3&district=${encodeURIComponent("Quận 1")}`,
    ])
      expect(strip((await get(url)).body)).toEqual(strip(await fromFiles(url)));
  });

  it("answers 500 when no release is active", async () => {
    await session.execute("RESET ROLE");
    await session.query(
      "UPDATE travel_planner.dataset_versions SET is_active = false",
    );
    await session.execute(`SET ROLE ${API_ROLE}`);
    try {
      const response = await get("/v1/places");
      expect(response.status).toBe(500);
      expect(response.body.type).toBe(PROBLEM_TYPE_BASE + "internal");
      expect(response.body.detail).toBe("Something went wrong on our side");
    } finally {
      await session.execute("RESET ROLE");
      await activateCatalog(session, first);
      await session.execute(`SET ROLE ${API_ROLE}`);
    }
  });

  it("publishes credited Commons photos in order for one ready release", async () => {
    await session.execute("RESET ROLE");
    try {
      await expect(
        importCatalogPhotos(session, dataDir, importing),
      ).rejects.toThrow("Select a ready dataset version");
      await session.query(
        `INSERT INTO travel_planner.place_photos
           (dataset_version_id, place_id, url, attribution, license, sort_order)
         VALUES ($1, 'p002', 'https://example.test/existing.jpg', 'Existing photographer', 'CC BY 4.0', 0)`,
        [first],
      );
      const result = await importCatalogPhotos(session, dataDir, first);
      expect(result.imported).toBeGreaterThan(0);
      // The previous deployment only reads this table. It must remain
      // unchanged when the operator imports the photos before deployment.
      const legacy = await session.query(
        "SELECT place_id FROM travel_planner.place_photos WHERE dataset_version_id = $1",
        [first],
      );
      expect(legacy.rows).toEqual([{ place_id: "p002" }]);
      expect(await importCatalogPhotos(session, dataDir, first)).toEqual({
        datasetVersionId: first,
        imported: 0,
        places: 0,
      });
    } finally {
      await session.execute(`SET ROLE ${API_ROLE}`);
    }
    const restarted = createDeployedApp({
      database,
      verifyToken: () =>
        Promise.resolve("00000000-0000-4000-8000-000000000001"),
    });
    const getPlace = async (path: string) => {
      const response = await restarted.inject({
        url: `/v1/places/${path}`,
        headers: { authorization: "Bearer user-1" },
      });
      expect(response.statusCode).toBe(200);
      return response.json<Record<string, unknown>>();
    };
    try {
      const museum = await getPlace("p001");
      expect(museum.photos).toMatchObject([
        { attribution: "Prenn", license: "CC BY-SA 3.0" },
        { attribution: "Christophe95", license: "CC BY-SA 4.0" },
        { attribution: "Rudolph.A.Furtado", license: "CC0" },
      ]);
      expect(museum.thumbnail).toEqual({
        url: "https://commons.wikimedia.org/wiki/Special:FilePath/War_Remnants_Museum,_HCMC,_front.JPG?width=960",
        attribution: "Prenn",
        license: "CC BY-SA 3.0",
      });
      expect((await getPlace("p006")).photos).toEqual([]);
      expect((await getPlace("p002")).photos).toEqual([
        {
          url: "https://example.test/existing.jpg",
          attribution: "Existing photographer",
          license: "CC BY 4.0",
        },
      ]);
      expect(
        (await getPlace(`p001?datasetVersionId=${second}`)).photos,
      ).toEqual([]);
    } finally {
      await restarted.close();
    }
  });

  it("keeps check-ins, reviews and bookmarks scoped to their dataset", async () => {
    const headers = {
      authorization: "Bearer user-1",
      "content-type": "application/json",
    };
    const within = (action: string, datasetVersionId: number) =>
      `/v1/me/places/p001${action}?datasetVersionId=${datasetVersionId}`;
    expect(
      (
        await app.inject({
          method: "PUT",
          url: within("/check-in", first),
          headers,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await app.inject({
          method: "PUT",
          url: within("/want-to-go", first),
          headers,
        })
      ).statusCode,
    ).toBe(204);
    const review = await app.inject({
      method: "PUT",
      url: within("/review", second),
      headers,
      payload: { stars: 5 },
    });
    expect(review.statusCode).toBe(409);
    expect(review.headers["content-type"]).toContain(
      "application/problem+json",
    );
    expect(review.json().type).toBe(PROBLEM_TYPE_BASE + "check-in-required");
    expect(
      (await app.inject({ url: within("", second), headers })).json(),
    ).toEqual({
      datasetVersionId: second,
      checkedInAt: null,
      wantToGo: false,
      myStars: null,
      rating: { count: 0, averageStars: null },
    });
  });
});
