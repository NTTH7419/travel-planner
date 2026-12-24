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
import { type SqlSession } from "../src/database/database.js";
import { migrate, migrationsDirectory } from "../src/database/migrations.js";
import {
  activateCatalog,
  importCatalog,
  type ImportedCatalog,
} from "../src/places/catalog.importer.js";
import {
  CATALOG_FILES,
  catalogManifest,
  verifyCatalogFiles,
} from "../src/places/catalog.release.js";
import { WEEKDAYS, clockMinute } from "../src/places/catalog.model.js";

const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
const verified = verifyCatalogFiles(dataDir);
const temporary = mkdtempSync(join(tmpdir(), "travel-catalog-test-"));
const changedData = join(temporary, "catalog");
cpSync(dataDir, changedData, { recursive: true });
// A new trusted test manifest, without touching the published catalog inputs.
writeFileSync(
  join(changedData, "README.md"),
  "A different checked catalog copy\n",
);
const changedMenus = JSON.parse(
  readFileSync(join(changedData, "menu_items.json"), "utf8"),
) as { price_vnd: number }[];
changedMenus[0]!.price_vnd = 12345;
writeFileSync(
  join(changedData, "menu_items.json"),
  JSON.stringify(changedMenus),
);
const changedManifest = structuredClone(catalogManifest);
changedManifest.fileHashes["README.md"] = createHash("sha256")
  .update(readFileSync(join(changedData, "README.md")))
  .digest("hex");

changedManifest.fileHashes["menu_items.json"] = createHash("sha256")
  .update(readFileSync(join(changedData, "menu_items.json")))
  .digest("hex");

describe("PostgreSQL catalog migrations and import (disposable embedded PostgreSQL)", () => {
  const postgres = new PGlite();
  const db: SqlSession = {
    query: async <Row extends object>(sql: string, values?: unknown[]) => {
      const result = await postgres.query<Row>(sql, values);
      return { rows: result.rows };
    },
    execute: async (sql) => {
      await postgres.exec(sql);
    },
  };
  let first: ImportedCatalog;

  beforeAll(async () => {
    expect(await migrate(db)).toEqual([
      "001_catalog.sql",
      "002_original_catalog_ids.sql",
      "003_accounts_groups_trips.sql",
      "004_planning.sql",
      "005_account_roles.sql",
      "006_schedules.sql",
      "007_commons_place_photos.sql",
      "008_your_places.sql",
      "009_community_posts.sql",
      "010_companions.sql",
    ]);
    first = await importCatalog(db, dataDir);
  }, 60_000);

  afterAll(async () => {
    await postgres.close();
    rmSync(temporary, { recursive: true, force: true });
  });

  it("applies migrations once, rejects modified history and rolls back failed migrations", async () => {
    expect(await migrate(db)).toEqual([]);
    const directory = join(temporary, "migrations");
    cpSync(migrationsDirectory, directory, { recursive: true });
    const original = readFileSync(join(directory, "001_catalog.sql"), "utf8");
    writeFileSync(
      join(directory, "001_catalog.sql"),
      original + "\n-- changed\n",
    );
    await expect(migrate(db, directory)).rejects.toThrow(
      "Applied migration changed",
    );
    writeFileSync(join(directory, "001_catalog.sql"), original);
    writeFileSync(
      join(directory, "003_failure.sql"),
      "CREATE TABLE travel_planner.should_rollback (id integer); SELECT nonexistent_migration_function();",
    );
    await expect(migrate(db, directory)).rejects.toThrow();
    expect(
      (
        await db.query(
          "SELECT to_regclass('travel_planner.should_rollback') AS table_name",
        )
      ).rows,
    ).toEqual([{ table_name: null }]);
    expect(
      (
        await db.query(
          "SELECT name FROM travel_planner_migrations.applied ORDER BY name",
        )
      ).rows,
    ).toEqual([
      { name: "001_catalog.sql" },
      { name: "002_original_catalog_ids.sql" },
      { name: "003_accounts_groups_trips.sql" },
      { name: "004_planning.sql" },
      { name: "005_account_roles.sql" },
      { name: "006_schedules.sql" },
      { name: "007_commons_place_photos.sql" },
      { name: "008_your_places.sql" },
      { name: "009_community_posts.sql" },
      { name: "010_companions.sql" },
    ]);
  });

  it("preserves published fields, nullable values, original string IDs and provenance", async () => {
    expect(first.reused).toBe(false);
    expect(first.active).toBe(false);
    const rows = (
      await db.query<Record<string, unknown>>(
        'SELECT * FROM travel_planner.places ORDER BY id COLLATE "C"',
      )
    ).rows;
    expect(rows).toHaveLength(150);
    for (const place of verified.data.places) {
      expect(rows.find((row) => row.id === place.id)).toEqual({
        id: place.id,
        dataset_version_id: first.datasetVersionId,
        name: place.name,
        name_en: place.nameEn,
        category: place.category,
        category_vi: place.categoryVi,
        district: place.district,
        address: place.address,
        lat: place.lat,
        lon: place.lon,
        coord_precision: place.coordPrecision,
        description: place.description,
        indoor_outdoor: place.indoorOutdoor,
        ticket_price_vnd: place.ticketPriceVnd,
        price_level: place.priceLevel,
        typical_duration_min: place.typicalDurationMin,
        opening_hours_note: place.openingHoursNote,
      });
    }
    const menu = (
      await db.query<Record<string, unknown>>(
        "SELECT * FROM travel_planner.menu_items",
      )
    ).rows;
    expect(menu).toHaveLength(602);
    for (const item of verified.data.menuItems) {
      expect(menu.find((row) => row.id === item.id)).toEqual({
        id: item.id,
        dataset_version_id: first.datasetVersionId,
        place_id: item.placeId,
        name: item.name,
        kind: item.kind,
        price_vnd: item.priceVnd,
      });
    }
    const release = (
      await db.query<Record<string, unknown>>(
        "SELECT * FROM travel_planner.dataset_versions",
      )
    ).rows[0]!;
    expect(release).toMatchObject({
      status: "ready",
      is_active: false,
      publisher_version: null,
      manifest_sha256: verified.manifestSha256,
      file_hashes: catalogManifest.fileHashes,
      matrix_metadata: {
        mode: verified.data.matrix.mode,
        unit: verified.data.matrix.unit,
        method: verified.data.matrix.method,
        source: verified.data.matrix.source,
        computed_at: verified.data.matrix.computedAt,
      },
    });
    const sources = (
      await db.query<Record<string, unknown>>(
        "SELECT place_id, url, covers FROM travel_planner.place_sources ORDER BY id",
      )
    ).rows;
    expect(sources).toEqual(
      verified.data.places.flatMap((place) =>
        place.sources.map((source) => ({
          place_id: place.id,
          ...source,
        })),
      ),
    );
    const interests = (
      await db.query<{
        dataset_version_id: number;
        place_id: string;
        interest_code: string;
      }>(
        "SELECT * FROM travel_planner.place_interests ORDER BY place_id, interest_code",
      )
    ).rows;
    expect(interests).toEqual(
      verified.data.places
        .flatMap((place) =>
          place.interests.map((interest_code) => ({
            dataset_version_id: first.datasetVersionId,
            place_id: place.id,
            interest_code,
          })),
        )
        .sort(
          (a, b) =>
            (a.place_id < b.place_id ? -1 : a.place_id > b.place_id ? 1 : 0) ||
            a.interest_code.localeCompare(b.interest_code),
        ),
    );
    expect(
      (await db.query("SELECT * FROM travel_planner.place_photos")).rows,
    ).toEqual([]);
  });

  it("stores all opening days, exact periods and all directed matrix cells", async () => {
    const days = (
      await db.query(
        "SELECT * FROM travel_planner.place_opening_days ORDER BY place_id, weekday",
      )
    ).rows;
    expect(days).toHaveLength(1050);
    const periods = (
      await db.query(
        "SELECT * FROM travel_planner.place_opening_periods ORDER BY place_id, weekday, period_no",
      )
    ).rows;
    const expectedDays: object[] = [];
    const expectedPeriods: object[] = [];
    for (const place of [...verified.data.places].sort((a, b) =>
      a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
    )) {
      const place_id = place.id;
      WEEKDAYS.forEach((day, index) => {
        expectedDays.push({
          dataset_version_id: first.datasetVersionId,
          place_id,
          weekday: index + 1,
          closed: place.openingHours[day].length === 0,
        });
        place.openingHours[day].forEach(([opens, closes], i) =>
          expectedPeriods.push({
            dataset_version_id: first.datasetVersionId,
            place_id,
            weekday: index + 1,
            period_no: i + 1,
            opens_minute: clockMinute(opens, false),
            closes_minute: clockMinute(closes, true),
          }),
        );
      });
    }
    expect(days).toEqual(expectedDays);
    expect(periods).toEqual(expectedPeriods);
    expect(periods.some((row) => row.closes_minute === 1560)).toBe(true);
    const travel = (
      await db.query<{
        from_place_id: string;
        to_place_id: string;
        minutes: number;
        distance_m: number;
      }>(
        "SELECT from_place_id, to_place_id, minutes, distance_m FROM travel_planner.travel_times",
      )
    ).rows;
    expect(travel).toHaveLength(22500);
    const indices = new Map(
      verified.data.matrix.placeIds.map((source, index) => [source, index]),
    );
    for (const row of travel) {
      const i = indices.get(row.from_place_id)!;
      const j = indices.get(row.to_place_id)!;
      expect(row.minutes).toBe(verified.data.matrix.minutes[i]![j]);
      expect(row.distance_m).toBe(verified.data.matrix.distanceM[i]![j]);
    }
    expect(
      travel.filter((row) => row.from_place_id === row.to_place_id),
    ).toHaveLength(150);
    expect(travel.some((row) => row.distance_m === 0 && row.minutes > 0)).toBe(
      true,
    );
  });

  it("reimports without inserting rows or changing IDs, and activates only explicitly", async () => {
    const repeated = await importCatalog(db, dataDir);
    expect(repeated).toEqual({ ...first, reused: true });
    await activateCatalog(db, first.datasetVersionId);
    expect((await importCatalog(db, dataDir)).active).toBe(true);
    await expect(activateCatalog(db, 2147483647)).rejects.toThrow(
      "No such ready",
    );
    expect(
      (
        await db.query(
          "SELECT id FROM travel_planner.dataset_versions WHERE is_active",
        )
      ).rows,
    ).toEqual([{ id: first.datasetVersionId }]);
  });

  it("rejects mismatched source hashes before opening a transaction", async () => {
    let touched = false;
    const neverConnect: SqlSession = {
      query: () => {
        touched = true;
        throw new Error("Unexpected DB access");
      },
      execute: () => {
        touched = true;
        throw new Error("Unexpected DB access");
      },
    };
    await expect(importCatalog(neverConnect, changedData)).rejects.toThrow(
      "SHA-256 mismatch",
    );
    const badCounts = structuredClone(catalogManifest);
    badCounts.counts.menuItems++;
    await expect(
      importCatalog(neverConnect, dataDir, { manifest: badCounts }),
    ).rejects.toThrow("counts");
    expect(touched).toBe(false);
  });

  it("rolls back an interrupted import and keeps the previously active release", async () => {
    const failing: SqlSession = {
      ...db,
      execute: async (sql) => {
        if (sql === "SET CONSTRAINTS ALL IMMEDIATE")
          throw new Error("Injected interruption before publication");
        await db.execute(sql);
      },
    };
    await expect(
      importCatalog(failing, changedData, {
        manifest: changedManifest,
        activate: true,
      }),
    ).rejects.toThrow("Injected interruption");
    expect(
      (
        await db.query(
          "SELECT id, is_active FROM travel_planner.dataset_versions",
        )
      ).rows,
    ).toEqual([{ id: first.datasetVersionId, is_active: true }]);
    expect(
      (
        await db.query(
          "SELECT count(*)::integer AS n FROM travel_planner.places",
        )
      ).rows,
    ).toEqual([{ n: 150 }]);
  }, 30_000);

  it("creates a separate release with the same original IDs isolated by version", async () => {
    const second = await importCatalog(db, changedData, {
      manifest: changedManifest,
      activate: true,
    });
    expect(second.datasetVersionId).not.toBe(first.datasetVersionId);
    expect(second.active).toBe(true);
    expect(
      (
        await db.query(
          "SELECT dataset_version_id, id, price_vnd FROM travel_planner.menu_items WHERE id = 'p001-m1' ORDER BY dataset_version_id",
        )
      ).rows,
    ).toEqual([
      {
        dataset_version_id: first.datasetVersionId,
        id: "p001-m1",
        price_vnd: 60000,
      },
      {
        dataset_version_id: second.datasetVersionId,
        id: "p001-m1",
        price_vnd: 12345,
      },
    ]);
    expect(await importCatalog(db, dataDir)).toEqual({
      ...first,
      reused: true,
      active: false,
    });
    expect(
      (
        await db.query(
          "SELECT dataset_version_id, id FROM travel_planner.places WHERE id = 'p001' ORDER BY dataset_version_id",
        )
      ).rows,
    ).toEqual([
      { dataset_version_id: first.datasetVersionId, id: "p001" },
      { dataset_version_id: second.datasetVersionId, id: "p001" },
    ]);
    expect(
      (
        await db.query(
          "SELECT id FROM travel_planner.dataset_versions WHERE is_active",
        )
      ).rows,
    ).toEqual([{ id: second.datasetVersionId }]);
    await importCatalog(db, dataDir, { activate: true });
    expect(
      (
        await db.query(
          "SELECT id FROM travel_planner.dataset_versions WHERE is_active",
        )
      ).rows,
    ).toEqual([{ id: first.datasetVersionId }]);
  }, 30_000);

  it("protects published rows and release metadata against writes", async () => {
    for (const sql of [
      "UPDATE travel_planner.places SET ticket_price_vnd = 1",
      "DELETE FROM travel_planner.menu_items",
      "DELETE FROM travel_planner.place_opening_days",
      "UPDATE travel_planner.place_opening_periods SET closes_minute = opens_minute + 1",
      "DELETE FROM travel_planner.place_interests",
      "DELETE FROM travel_planner.place_sources",
      "DELETE FROM travel_planner.travel_times",
      "UPDATE travel_planner.dataset_versions SET status = 'importing'",
      "UPDATE travel_planner.dataset_versions SET file_hashes = '{}'::jsonb",
      "DELETE FROM travel_planner.dataset_versions",
    ])
      await expect(db.execute(sql)).rejects.toThrow("immutable");
    // A second active release is blocked even for the administrative owner.
    await expect(
      db.execute("UPDATE travel_planner.dataset_versions SET is_active = true"),
    ).rejects.toThrow();
  });

  it("enforces required children at COMMIT and prevents incomplete publication", async () => {
    await db.execute("BEGIN");
    const release = (
      await db.query<{ id: number }>(
        `INSERT INTO travel_planner.dataset_versions (label, checked_at, manifest_sha256, file_hashes, matrix_metadata)
       VALUES ('incomplete', '2026-11-24', $1, '{}'::jsonb, '{}'::jsonb) RETURNING id`,
        ["a".repeat(64)],
      )
    ).rows[0]!.id;
    await db.query(
      `INSERT INTO travel_planner.places (dataset_version_id, id, name, category, category_vi, district, address, lat, lon, coord_precision, description, indoor_outdoor, ticket_price_vnd, price_level, typical_duration_min)
       VALUES ($1, 'test', 'test', 'cafe', 'test', 'test', 'test', 0, 0, 'poi', 'test', 'indoor', 0, 1, 1)`,
      [release],
    );
    await expect(db.execute("COMMIT")).rejects.toThrow("Incomplete place");
    await db.execute("ROLLBACK");
    expect(
      (
        await db.query(
          "SELECT id FROM travel_planner.dataset_versions WHERE label = 'incomplete'",
        )
      ).rows,
    ).toEqual([]);
    await db.execute("BEGIN");
    const empty = (
      await db.query<{ id: number }>(
        `INSERT INTO travel_planner.dataset_versions (label, checked_at, manifest_sha256, file_hashes, matrix_metadata)
       VALUES ('empty', '2026-11-24', $1, '{}'::jsonb, '{}'::jsonb) RETURNING id`,
        ["b".repeat(64)],
      )
    ).rows[0]!.id;
    await expect(
      db.query(
        "UPDATE travel_planner.dataset_versions SET status = 'ready' WHERE id = $1",
        [empty],
      ),
    ).rejects.toThrow("Empty release");
    await db.execute("ROLLBACK");
  });

  it("keeps the published catalog bytes unchanged during import", () => {
    for (const file of CATALOG_FILES) {
      expect(
        createHash("sha256")
          .update(readFileSync(join(dataDir, file)))
          .digest("hex"),
      ).toBe(catalogManifest.fileHashes[file]);
    }
  });

  it("rejects a re-saved copy of the published places, even with equal content", () => {
    const copy = join(temporary, "re-saved");
    cpSync(dataDir, copy, { recursive: true });
    const places: unknown = JSON.parse(
      readFileSync(join(copy, "places.json"), "utf8"),
    );
    writeFileSync(join(copy, "places.json"), JSON.stringify(places, null, 4));
    expect(() => verifyCatalogFiles(copy)).toThrow(
      "SHA-256 mismatch: places.json",
    );
  });

  it("allows a separate backend role to read but not write catalog tables", async () => {
    await db.execute(`
      CREATE ROLE catalog_reader;
      GRANT USAGE ON SCHEMA travel_planner TO catalog_reader;
      GRANT SELECT ON ALL TABLES IN SCHEMA travel_planner TO catalog_reader;
      SET ROLE catalog_reader;
    `);
    try {
      expect(
        (
          await db.query(
            "SELECT count(*)::integer AS n FROM travel_planner.places",
          )
        ).rows,
      ).toEqual([{ n: 300 }]);
      await expect(
        db.execute("UPDATE travel_planner.places SET ticket_price_vnd = 0"),
      ).rejects.toThrow("permission denied");
      await expect(
        db.execute("SELECT travel_planner.assert_complete_release(1)"),
      ).rejects.toThrow("permission denied");
    } finally {
      await db.execute("RESET ROLE");
    }
  });

  it("rejects missing menus, inconsistent closed days and overlapping periods at transaction completion", async () => {
    for (const fault of ["menu", "closed", "overlap"] as const) {
      await db.execute("BEGIN");
      try {
        const release = (
          await db.query<{ id: number }>(
            `INSERT INTO travel_planner.dataset_versions (label, checked_at, manifest_sha256, file_hashes, matrix_metadata)
           VALUES ($1, '2026-11-24', $2, '{}'::jsonb, '{}'::jsonb) RETURNING id`,
            [fault, createHash("sha256").update(fault).digest("hex")],
          )
        ).rows[0]!.id;
        const place = (
          await db.query<{ id: string }>(
            `INSERT INTO travel_planner.places (dataset_version_id, id, name, category, category_vi, district, address, lat, lon, coord_precision, description, indoor_outdoor, ticket_price_vnd, price_level, typical_duration_min)
           VALUES ($1, 'test', 'test', 'cafe', 'test', 'test', 'test', 0, 0, 'poi', 'test', 'indoor', 0, 1, 1) RETURNING id`,
            [release],
          )
        ).rows[0]!.id;
        await db.query(
          `INSERT INTO travel_planner.place_opening_days (dataset_version_id, place_id, weekday, closed) SELECT $1, $2, day, true FROM generate_series(1, 7) AS day`,
          [release, place],
        );
        if (fault !== "menu")
          await db.query(
            `INSERT INTO travel_planner.menu_items (dataset_version_id, id, place_id, name, kind, price_vnd) VALUES ($1, 'test-item', $2, 'Free', 'ticket', 0)`,
            [release, place],
          );
        if (fault === "closed")
          await db.query(
            "UPDATE travel_planner.place_opening_days SET closed = false WHERE dataset_version_id = $1 AND place_id = $2 AND weekday = 1",
            [release, place],
          );
        if (fault === "overlap") {
          await db.query(
            "UPDATE travel_planner.place_opening_days SET closed = false WHERE dataset_version_id = $1 AND place_id = $2 AND weekday = 1",
            [release, place],
          );
          await db.query(
            "INSERT INTO travel_planner.place_opening_periods (dataset_version_id, place_id, weekday, period_no, opens_minute, closes_minute) VALUES ($1, $2, 1, 1, 600, 720), ($1, $2, 1, 2, 700, 800)",
            [release, place],
          );
        }
        await expect(db.execute("COMMIT")).rejects.toThrow("Incomplete place");
      } finally {
        await db.execute("ROLLBACK");
      }
    }
  });

  it("enforces SQL price/coordinate/enumeration checks and composite release foreign keys", async () => {
    const badRows = [
      { field: "ticket_price_vnd", expression: "NULL" },
      { field: "ticket_price_vnd", expression: "-1" },
      { field: "price_level", expression: "5" },
      { field: "lat", expression: "91" },
      { field: "lon", expression: "'NaN'::double precision" },
      { field: "category", expression: "'invented'" },
    ];
    for (const { field, expression } of badRows) {
      await db.execute("BEGIN");
      try {
        const release = (
          await db.query<{ id: number }>(
            `INSERT INTO travel_planner.dataset_versions (label, checked_at, manifest_sha256, file_hashes, matrix_metadata)
           VALUES ('sql-check', '2026-11-24', $1, '{}'::jsonb, '{}'::jsonb) RETURNING id`,
            ["c".repeat(64)],
          )
        ).rows[0]!.id;
        await db.query(
          `INSERT INTO travel_planner.places
          (dataset_version_id, id, name, category, category_vi, district, address, lat, lon, coord_precision, description, indoor_outdoor, ticket_price_vnd, price_level, typical_duration_min)
          VALUES ($1, 'test', 'test', 'cafe', 'test', 'test', 'test', 0, 0, 'poi', 'test', 'indoor', 0, 1, 1)`,
          [release],
        );
        await expect(
          db.execute(
            `UPDATE travel_planner.places SET ${field} = ${expression} WHERE dataset_version_id = ${release}`,
          ),
        ).rejects.toThrow();
      } finally {
        await db.execute("ROLLBACK");
      }
    }
    await db.execute("BEGIN");
    try {
      const release = (
        await db.query<{ id: number }>(
          `INSERT INTO travel_planner.dataset_versions (label, checked_at, manifest_sha256, file_hashes, matrix_metadata)
         VALUES ('wrong-release', '2026-11-24', $1, '{}'::jsonb, '{}'::jsonb) RETURNING id`,
          ["d".repeat(64)],
        )
      ).rows[0]!.id;
      await expect(
        db.query(
          `INSERT INTO travel_planner.menu_items
        (dataset_version_id, id, place_id, name, kind, price_vnd)
        VALUES ($1, 'wrong-place-release', $2, 'test', 'ticket', 0)`,
          [release, "p001"],
        ),
      ).rejects.toThrow("foreign key");
    } finally {
      await db.execute("ROLLBACK");
    }
  });
});
