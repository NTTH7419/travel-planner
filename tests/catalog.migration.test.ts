import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import type { SqlSession } from "../src/database/database.js";
import { migrate, migrationsDirectory } from "../src/database/migrations.js";
import {
  activateCatalog,
  importCatalog,
} from "../src/places/catalog.importer.js";
import { clockMinute, WEEKDAYS } from "../src/places/catalog.model.js";
import { verifyCatalogFiles } from "../src/places/catalog.release.js";

const directory = fileURLToPath(new URL("../data/", import.meta.url));
const verified = verifyCatalogFiles(directory);
const tables = [
  "dataset_versions",
  "places",
  "menu_items",
  "place_opening_days",
  "place_opening_periods",
  "place_interests",
  "place_sources",
  "place_photos",
  "travel_times",
];

// Seed the actual 001 schema independently of the new importer. Explicit,
// reverse-order legacy identities catch digit/offset/row-position conversion.
async function seedLegacy(db: SqlSession, hash: string): Promise<number> {
  await db.execute("BEGIN");
  const version = (
    await db.query<{ id: number }>(
      `INSERT INTO travel_planner.dataset_versions
    (label, checked_at, manifest_sha256, file_hashes, matrix_metadata)
    VALUES ('legacy', '2026-11-24', $1, $2::jsonb, $3::jsonb) RETURNING id`,
      [
        hash,
        JSON.stringify(verified.manifest.fileHashes),
        JSON.stringify(verified.data.matrix),
      ],
    )
  ).rows[0]!.id;
  async function insert(
    table: string,
    declaration: string,
    rows: object[],
    identity = false,
  ) {
    const columns = declaration
      .split(",")
      .map((f) => f.trim().split(/\s+/)[0]!);
    await db.query(
      `INSERT INTO travel_planner.${table} (${columns.join(",")})
      ${identity ? "OVERRIDING SYSTEM VALUE" : ""}
      SELECT * FROM jsonb_to_recordset($1::jsonb) AS input(${declaration})`,
      [JSON.stringify(rows)],
    );
  }
  const ids = new Map(
    verified.data.places.map((p, i) => [p.id, version * 10000 + 150 - i]),
  );
  const rawPlaces = JSON.parse(
    readFileSync(join(directory, "places.json"), "utf8"),
  ) as { id: string }[];
  await insert(
    "places",
    `id integer, dataset_version_id integer, source_id text,
    name text, name_en text, category text, category_vi text, district text, address text,
    lat double precision, lon double precision, coord_precision text, description text,
    indoor_outdoor text, ticket_price_vnd integer, price_level integer,
    typical_duration_min integer, opening_hours_note text`,
    rawPlaces.map((p) => ({
      ...p,
      id: ids.get(p.id),
      source_id: p.id,
      dataset_version_id: version,
    })),
    true,
  );
  const days: object[] = [],
    periods: object[] = [],
    interests: object[] = [],
    sources: object[] = [];
  for (const p of verified.data.places) {
    const place_id = ids.get(p.id)!;
    WEEKDAYS.forEach((d, i) => {
      days.push({
        place_id,
        weekday: i + 1,
        closed: p.openingHours[d].length === 0,
      });
      p.openingHours[d].forEach(([a, b], j) =>
        periods.push({
          place_id,
          weekday: i + 1,
          period_no: j + 1,
          opens_minute: clockMinute(a, false),
          closes_minute: clockMinute(b, true),
        }),
      );
    });
    interests.push(
      ...p.interests.map((interest_code) => ({ place_id, interest_code })),
    );
    sources.push(...p.sources.map((source) => ({ place_id, ...source })));
  }
  await insert(
    "place_opening_days",
    "place_id integer, weekday integer, closed boolean",
    days,
  );
  await insert(
    "place_opening_periods",
    "place_id integer, weekday integer, period_no integer, opens_minute integer, closes_minute integer",
    periods,
  );
  await insert(
    "place_interests",
    "place_id integer, interest_code text",
    interests,
  );
  await insert(
    "place_sources",
    "place_id integer, url text, covers text[]",
    sources,
  );
  await insert(
    "menu_items",
    "id integer, dataset_version_id integer, source_id text, place_id integer, name text, kind text, price_vnd integer",
    verified.data.menuItems.map((m, i) => ({
      id: version * 10000 + 602 - i,
      dataset_version_id: version,
      source_id: m.id,
      place_id: ids.get(m.placeId),
      name: m.name,
      kind: m.kind,
      price_vnd: m.priceVnd,
    })),
    true,
  );
  const travel: object[] = [];
  verified.data.matrix.placeIds.forEach((a, i) =>
    verified.data.matrix.placeIds.forEach((b, j) =>
      travel.push({
        dataset_version_id: version,
        from_place_id: ids.get(a),
        to_place_id: ids.get(b),
        minutes: verified.data.matrix.minutes[i]![j],
        distance_m: verified.data.matrix.distanceM[i]![j],
      }),
    ),
  );
  await insert(
    "travel_times",
    "dataset_version_id integer, from_place_id integer, to_place_id integer, minutes integer, distance_m integer",
    travel,
  );
  await insert(
    "place_photos",
    "place_id integer, url text, attribution text, license text, sort_order integer",
    [
      {
        place_id: ids.get("p001"),
        url: "https://example.com/photo",
        attribution: "test",
        license: "test",
        sort_order: 0,
      },
    ],
  );
  await db.execute("SET CONSTRAINTS ALL IMMEDIATE");
  await db.query(
    "UPDATE travel_planner.dataset_versions SET status = 'ready' WHERE id = $1",
    [version],
  );
  await db.execute("COMMIT");
  return version;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value !== null && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stable(v)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
async function snapshot(db: SqlSession, legacy: boolean) {
  const result: Record<string, string[]> = {};
  for (const table of tables) {
    let expr = "to_jsonb(t)",
      joins = "";
    if (legacy && table === "places")
      expr =
        "to_jsonb(t) - 'id' - 'source_id' || jsonb_build_object('id',t.source_id)";
    else if (legacy && table === "menu_items") {
      expr =
        "to_jsonb(t) - 'id' - 'source_id' - 'place_id' || jsonb_build_object('id',t.source_id,'place_id',p.source_id)";
      joins = "JOIN travel_planner.places p ON p.id=t.place_id";
    } else if (legacy && table === "travel_times") {
      expr =
        "to_jsonb(t) - 'from_place_id' - 'to_place_id' || jsonb_build_object('from_place_id',p.source_id,'to_place_id',q.source_id)";
      joins =
        "JOIN travel_planner.places p ON p.id=t.from_place_id JOIN travel_planner.places q ON q.id=t.to_place_id";
    } else if (legacy && table !== "dataset_versions") {
      expr =
        "to_jsonb(t) - 'place_id' || jsonb_build_object('place_id',p.source_id,'dataset_version_id',p.dataset_version_id)";
      joins = "JOIN travel_planner.places p ON p.id=t.place_id";
    }
    result[table] = (
      await db.query<{ row: unknown }>(
        `SELECT ${expr} AS row FROM travel_planner.${table} t ${joins}`,
      )
    ).rows
      .map((r) => stable(r.row))
      .sort();
  }
  return result;
}

it("upgrades populated 001 releases in place without losing data, metadata, grants or history", async () => {
  const temporary = mkdtempSync(join(tmpdir(), "travel-legacy-migration-"));
  const postgres = new PGlite();
  const db: SqlSession = {
    query: async <Row extends object>(sql: string, values?: unknown[]) => ({
      rows: (await postgres.query<Row>(sql, values)).rows,
    }),
    execute: async (sql) => {
      await postgres.exec(sql);
    },
  };
  try {
    copyFileSync(
      join(migrationsDirectory, "001_catalog.sql"),
      join(temporary, "001_catalog.sql"),
    );
    expect(await migrate(db, temporary)).toEqual(["001_catalog.sql"]);
    const first = await seedLegacy(db, verified.manifestSha256);
    const second = await seedLegacy(db, "f".repeat(64));
    await db.query(
      "UPDATE travel_planner.dataset_versions SET is_active = true WHERE id = $1",
      [second],
    );
    await db.execute(
      "CREATE ROLE prior_reader; GRANT USAGE ON SCHEMA travel_planner TO prior_reader; GRANT SELECT ON ALL TABLES IN SCHEMA travel_planner TO prior_reader;",
    );
    const before = await snapshot(db, true);
    await expect(importCatalog(db, directory)).rejects.toThrow(
      "db:migrate first",
    );
    await expect(activateCatalog(db, first)).rejects.toThrow(
      "db:migrate first",
    );
    expect(await snapshot(db, true)).toEqual(before);
    expect(await migrate(db)).toEqual([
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
    expect(await snapshot(db, false)).toEqual(before);
    expect(await migrate(db)).toEqual([]);
    expect(
      (
        await db.query(
          "SELECT id FROM travel_planner.dataset_versions WHERE is_active",
        )
      ).rows,
    ).toEqual([{ id: second }]);
    expect(
      (
        await db.query(
          "SELECT table_name,data_type,is_identity FROM information_schema.columns WHERE table_schema='travel_planner' AND table_name IN ('places','menu_items') AND column_name='id' ORDER BY table_name",
        )
      ).rows,
    ).toEqual([
      { table_name: "menu_items", data_type: "text", is_identity: "NO" },
      { table_name: "places", data_type: "text", is_identity: "NO" },
    ]);
    expect(
      (
        await db.query(
          "SELECT table_name FROM information_schema.columns WHERE table_schema='travel_planner' AND column_name='source_id'",
        )
      ).rows,
    ).toEqual([]);
    expect(
      (
        await db.query(
          "SELECT name,sha256 FROM travel_planner_migrations.applied WHERE name='001_catalog.sql'",
        )
      ).rows,
    ).toEqual([
      {
        name: "001_catalog.sql",
        sha256: createHash("sha256")
          .update(readFileSync(join(migrationsDirectory, "001_catalog.sql")))
          .digest("hex"),
      },
    ]);
    expect(await importCatalog(db, directory)).toEqual({
      datasetVersionId: first,
      manifestSha256: verified.manifestSha256,
      reused: true,
      active: false,
    });
    await db.execute("SET ROLE prior_reader");
    expect(
      (
        await db.query(
          "SELECT count(*)::integer AS n FROM travel_planner.places",
        )
      ).rows,
    ).toEqual([{ n: 300 }]);
    await expect(
      db.execute("SELECT travel_planner.assert_complete_place(1,'p001')"),
    ).rejects.toThrow("permission denied");
    await db.execute("RESET ROLE");
    await expect(
      db.execute("DELETE FROM travel_planner.menu_items WHERE id='p001-m1'"),
    ).rejects.toThrow("immutable");
  } finally {
    await postgres.close();
    rmSync(temporary, { recursive: true, force: true });
  }
}, 60000);
