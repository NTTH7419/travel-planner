import { transaction, type SqlSession } from "../database/database.js";
import { WEEKDAYS, clockMinute } from "./catalog.model.js";
import { verifyCatalogFiles, type CatalogManifest } from "./catalog.release.js";

export interface ImportedCatalog {
  datasetVersionId: number;
  manifestSha256: string;
  reused: boolean;
  active: boolean;
}

async function requireOriginalIds(db: SqlSession): Promise<void> {
  const { rows } = await db.query<{
    table_name: string;
    data_type: string;
    is_identity: string;
  }>(
    `SELECT table_name, data_type, is_identity FROM information_schema.columns
     WHERE table_schema = 'travel_planner' AND table_name IN ('places', 'menu_items')
       AND column_name = 'id'`,
  );
  if (
    rows.length !== 2 ||
    rows.some((row) => row.data_type !== "text" || row.is_identity !== "NO")
  ) {
    throw new Error(
      "Run db:migrate first: original catalog ID schema required",
    );
  }
}

// Table/column declarations are internal constants, never CLI/model input.
async function insertRows(
  db: SqlSession,
  table: string,
  declaration: string,
  rows: object[],
  order = "",
): Promise<void> {
  if (rows.length === 0) return;
  // Forward migrations may append columns in a different physical order.
  const columns = declaration
    .split(",")
    .map((field) => field.trim().split(/\s+/)[0]!);
  await db.query(
    `INSERT INTO travel_planner.${table} (${columns.join(", ")})
     SELECT * FROM jsonb_to_recordset($1::jsonb) AS input(${declaration}) ${order}`,
    [JSON.stringify(rows)],
  );
}

async function activate(db: SqlSession, version: number): Promise<void> {
  const { rows } = await db.query<{ id: number }>(
    "SELECT id FROM travel_planner.dataset_versions WHERE id = $1 AND status = 'ready' FOR UPDATE",
    [version],
  );
  if (rows.length !== 1) throw new Error("No such ready dataset version");
  await db.query(
    "UPDATE travel_planner.dataset_versions SET is_active = false WHERE is_active AND id <> $1",
    [version],
  );
  await db.query(
    "UPDATE travel_planner.dataset_versions SET is_active = true WHERE id = $1",
    [version],
  );
}

export async function activateCatalog(
  db: SqlSession,
  version: number,
): Promise<void> {
  if (!Number.isInteger(version) || version < 1 || version > 2_147_483_647)
    throw new Error("Invalid dataset version ID");
  await transaction(db, async () => {
    await db.query("SELECT pg_advisory_xact_lock(73031, 2)");
    await requireOriginalIds(db);
    await activate(db, version);
  });
}

export async function importCatalog(
  db: SqlSession,
  directory: string,
  options: { manifest?: CatalogManifest; activate?: boolean } = {},
): Promise<ImportedCatalog> {
  // Validation finishes before BEGIN; failures cannot leave partial DB state.
  const { data, manifest, manifestSha256 } = verifyCatalogFiles(
    directory,
    options.manifest,
  );
  return transaction(db, async () => {
    // One catalog publication/activation lock also serializes concurrent imports
    // of the same manifest. Old releases and their original string IDs are retained.
    await db.query("SELECT pg_advisory_xact_lock(73031, 2)");
    await requireOriginalIds(db);
    const existing = await db.query<{
      id: number;
      status: string;
      is_active: boolean;
    }>(
      "SELECT id, status, is_active FROM travel_planner.dataset_versions WHERE manifest_sha256 = $1 FOR UPDATE",
      [manifestSha256],
    );
    const previous = existing.rows[0];
    if (previous) {
      if (previous.status !== "ready")
        throw new Error("Manifest already exists as an unpublished release");
      if (options.activate) await activate(db, previous.id);
      return {
        datasetVersionId: previous.id,
        manifestSha256,
        reused: true,
        active: options.activate || previous.is_active,
      };
    }
    const release = await db.query<{ id: number }>(
      `INSERT INTO travel_planner.dataset_versions
       (label, publisher_version, checked_at, manifest_sha256, file_hashes, matrix_metadata)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb) RETURNING id`,
      [
        manifest.label,
        manifest.publisherVersion,
        manifest.checkedAt,
        manifestSha256,
        JSON.stringify(manifest.fileHashes),
        JSON.stringify({
          mode: data.matrix.mode,
          unit: data.matrix.unit,
          method: data.matrix.method,
          source: data.matrix.source,
          computed_at: data.matrix.computedAt,
        }),
      ],
    );
    const version = release.rows[0]!.id;
    // Catalog IDs are copied verbatim; only the release uses a numeric identity.
    await db.query(
      `INSERT INTO travel_planner.places
       (dataset_version_id, id, name, name_en, category, category_vi,
        district, address, lat, lon, coord_precision, description, indoor_outdoor,
        ticket_price_vnd, price_level, typical_duration_min, opening_hours_note)
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS input(
        dataset_version_id integer, id text, name text, name_en text,
        category text, category_vi text, district text, address text,
        lat double precision, lon double precision, coord_precision text,
        description text, indoor_outdoor text, ticket_price_vnd integer,
        price_level integer, typical_duration_min integer, opening_hours_note text)
       ORDER BY id COLLATE "C"`,
      [
        JSON.stringify(
          data.places.map((place) => ({
            dataset_version_id: version,
            id: place.id,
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
          })),
        ),
      ],
    );
    const days: object[] = [];
    const periods: object[] = [];
    const interests: object[] = [];
    const sources: object[] = [];
    for (const place of data.places) {
      const place_id = place.id;
      WEEKDAYS.forEach((day, index) => {
        const weekday = index + 1;
        days.push({
          dataset_version_id: version,
          place_id,
          weekday,
          closed: place.openingHours[day].length === 0,
        });
        place.openingHours[day].forEach(([opens, closes], period) => {
          periods.push({
            dataset_version_id: version,
            place_id,
            weekday,
            period_no: period + 1,
            opens_minute: clockMinute(opens, false),
            closes_minute: clockMinute(closes, true),
          });
        });
      });
      for (const interest_code of place.interests)
        interests.push({
          dataset_version_id: version,
          place_id,
          interest_code,
        });
      for (const source of place.sources)
        sources.push({ dataset_version_id: version, place_id, ...source });
    }
    await insertRows(
      db,
      "place_opening_days",
      "dataset_version_id integer, place_id text, weekday integer, closed boolean",
      days,
    );
    await insertRows(
      db,
      "place_opening_periods",
      "dataset_version_id integer, place_id text, weekday integer, period_no integer, opens_minute integer, closes_minute integer",
      periods,
    );
    await insertRows(
      db,
      "place_interests",
      "dataset_version_id integer, place_id text, interest_code text",
      interests,
    );
    // Sources have their own identity column, omitted here.
    await db.query(
      `INSERT INTO travel_planner.place_sources (dataset_version_id, place_id, url, covers)
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS input(dataset_version_id integer, place_id text, url text, covers text[])`,
      [JSON.stringify(sources)],
    );
    await db.query(
      `INSERT INTO travel_planner.menu_items (dataset_version_id, id, place_id, name, kind, price_vnd)
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS input(
        dataset_version_id integer, id text, place_id text, name text, kind text, price_vnd integer)
       ORDER BY id COLLATE "C"`,
      [
        JSON.stringify(
          data.menuItems.map((item) => ({
            dataset_version_id: version,
            id: item.id,
            place_id: item.placeId,
            name: item.name,
            kind: item.kind,
            price_vnd: item.priceVnd,
          })),
        ),
      ],
    );
    const travel: object[] = [];
    data.matrix.placeIds.forEach((from, i) => {
      data.matrix.placeIds.forEach((to, j) => {
        travel.push({
          dataset_version_id: version,
          from_place_id: from,
          to_place_id: to,
          minutes: data.matrix.minutes[i]![j],
          distance_m: data.matrix.distanceM[i]![j],
        });
      });
    });
    await insertRows(
      db,
      "travel_times",
      "dataset_version_id integer, from_place_id text, to_place_id text, minutes integer, distance_m integer",
      travel,
    );
    const counts = await db.query<{
      places: number;
      menu: number;
      travel: number;
    }>(
      `SELECT
        (SELECT count(*)::integer FROM travel_planner.places WHERE dataset_version_id = $1) AS places,
        (SELECT count(*)::integer FROM travel_planner.menu_items WHERE dataset_version_id = $1) AS menu,
        (SELECT count(*)::integer FROM travel_planner.travel_times WHERE dataset_version_id = $1) AS travel`,
      [version],
    );
    const count = counts.rows[0]!;
    if (
      count.places !== manifest.counts.places ||
      count.menu !== manifest.counts.menuItems ||
      count.travel !== manifest.counts.travelTimes
    )
      throw new Error("Stored catalog counts differ from manifest");
    // Flush deferred child checks before publication; guard_release additionally
    // checks the full matrix and provenance before accepting status = ready.
    await db.execute("SET CONSTRAINTS ALL IMMEDIATE");
    await db.query(
      "UPDATE travel_planner.dataset_versions SET status = 'ready' WHERE id = $1",
      [version],
    );
    if (options.activate) await activate(db, version);
    return {
      datasetVersionId: version,
      manifestSha256,
      reused: false,
      active: options.activate ?? false,
    };
  });
}
