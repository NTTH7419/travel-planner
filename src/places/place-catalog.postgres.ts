// Cache ready catalog releases per process. Photo imports are separate from
// the immutable catalog and run before deploying a fresh API instance.

import type { Database, SqlSession } from "../database/database.js";
import type {
  CatalogMenuItem,
  CatalogPlace,
  CatalogSource,
  OpeningPeriod,
  Weekday,
} from "./catalog.model.js";
import { WEEKDAYS } from "./catalog.model.js";
import type { PlaceCatalogStore } from "./place-catalog.store.js";
import {
  buildRelease,
  type CatalogRelease,
  type Photo,
} from "./place.model.js";

interface VersionRow {
  id: number;
  label: string;
  publisher_version: string | null;
  checked_at: string;
}
interface PlaceRow {
  id: string;
  name: string;
  name_en: string | null;
  category: CatalogPlace["category"];
  category_vi: string;
  district: string;
  address: string;
  lat: number;
  lon: number;
  coord_precision: CatalogPlace["coordPrecision"];
  description: string;
  indoor_outdoor: CatalogPlace["indoorOutdoor"];
  ticket_price_vnd: number;
  price_level: CatalogPlace["priceLevel"];
  typical_duration_min: number;
  opening_hours_note: string | null;
}
interface PeriodRow {
  place_id: string;
  weekday: number;
  opens_minute: number;
  closes_minute: number;
}

const clock = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

export class PostgresPlaceCatalog implements PlaceCatalogStore {
  private readonly cache = new Map<number, Promise<CatalogRelease>>();

  constructor(private readonly db: Database) {}

  async active(): Promise<number | undefined> {
    const { rows } = await this.db.use((db) =>
      db.query<{ id: number }>(
        "SELECT id FROM travel_planner.dataset_versions WHERE is_active AND status = 'ready'",
      ),
    );
    return rows[0]?.id;
  }

  async release(id: number): Promise<CatalogRelease | undefined> {
    const cached = this.cache.get(id);
    if (cached) return cached;
    const version = await this.readVersion(id);
    if (!version) return undefined;
    const loading = this.db.use((db) => readRelease(db, version));
    this.cache.set(id, loading);
    // A failed read is retried by the next request, not cached.
    loading.catch(() => this.cache.delete(id));
    return loading;
  }

  private async readVersion(id: number): Promise<VersionRow | undefined> {
    const { rows } = await this.db.use((db) =>
      db.query<VersionRow>(
        `SELECT id, label, publisher_version, to_char(checked_at, 'YYYY-MM-DD') AS checked_at
           FROM travel_planner.dataset_versions WHERE id = $1 AND status = 'ready'`,
        [id],
      ),
    );
    return rows[0];
  }
}

async function readRelease(
  db: SqlSession,
  version: VersionRow,
): Promise<CatalogRelease> {
  const args = [version.id];
  const places = await db.query<PlaceRow>(
    `SELECT id, name, name_en, category, category_vi, district, address, lat, lon,
            coord_precision, description, indoor_outdoor, ticket_price_vnd,
            price_level, typical_duration_min, opening_hours_note
       FROM travel_planner.places WHERE dataset_version_id = $1`,
    args,
  );
  const periods = await db.query<PeriodRow>(
    `SELECT place_id, weekday, opens_minute, closes_minute
       FROM travel_planner.place_opening_periods WHERE dataset_version_id = $1
      ORDER BY place_id, weekday, opens_minute`,
    args,
  );
  const interests = await db.query<{ place_id: string; interest_code: string }>(
    `SELECT place_id, interest_code FROM travel_planner.place_interests
      WHERE dataset_version_id = $1 ORDER BY place_id, interest_code`,
    args,
  );
  const sources = await db.query<{
    place_id: string;
    url: string;
    covers: string[];
  }>(
    `SELECT place_id, url, covers FROM travel_planner.place_sources
      WHERE dataset_version_id = $1 ORDER BY id`,
    args,
  );
  const menu = await db.query<{
    id: string;
    place_id: string;
    name: string;
    kind: CatalogMenuItem["kind"];
    price_vnd: number;
  }>(
    `SELECT id, place_id, name, kind, price_vnd FROM travel_planner.menu_items
      WHERE dataset_version_id = $1`,
    args,
  );
  const photos = await db.query<{ place_id: string } & Photo>(
    `SELECT place_id, url, attribution, license, sort_order
       FROM travel_planner.place_photos WHERE dataset_version_id = $1
      UNION ALL
     SELECT commons.place_id, commons.url, commons.attribution, commons.license, commons.sort_order
       FROM travel_planner.commons_place_photos commons
      WHERE commons.dataset_version_id = $1 AND NOT EXISTS (
        SELECT 1 FROM travel_planner.place_photos existing
         WHERE existing.dataset_version_id = $1 AND existing.place_id = commons.place_id
      )
      ORDER BY place_id, sort_order`,
    args,
  );

  const group = <Row extends { place_id: string }, T>(
    rows: readonly Row[],
    map: (row: Row) => T,
  ) => {
    const result = new Map<string, T[]>();
    for (const row of rows) {
      const list = result.get(row.place_id) ?? [];
      list.push(map(row));
      result.set(row.place_id, list);
    }
    return result;
  };

  const hours = new Map<string, Record<Weekday, OpeningPeriod[]>>();
  for (const place of places.rows)
    hours.set(
      place.id,
      Object.fromEntries(WEEKDAYS.map((day) => [day, []])) as unknown as Record<
        Weekday,
        OpeningPeriod[]
      >,
    );
  for (const row of periods.rows)
    hours
      .get(row.place_id)
      ?.[WEEKDAYS[row.weekday - 1]!].push([
        clock(row.opens_minute),
        clock(row.closes_minute),
      ]);

  const interestsOf = group(interests.rows, (row) => row.interest_code);
  const sourcesOf = group(sources.rows, (row): CatalogSource => ({
    url: row.url,
    covers: row.covers as CatalogSource["covers"],
  }));

  return buildRelease(
    {
      id: version.id,
      label: version.label,
      publisherVersion: version.publisher_version,
      checkedAt: version.checked_at,
    },
    places.rows.map((row): CatalogPlace => ({
      id: row.id,
      name: row.name,
      nameEn: row.name_en,
      category: row.category,
      categoryVi: row.category_vi,
      district: row.district,
      address: row.address,
      lat: row.lat,
      lon: row.lon,
      coordPrecision: row.coord_precision,
      description: row.description,
      indoorOutdoor: row.indoor_outdoor,
      ticketPriceVnd: row.ticket_price_vnd,
      priceLevel: row.price_level,
      typicalDurationMin: row.typical_duration_min,
      openingHours: hours.get(row.id)!,
      openingHoursNote: row.opening_hours_note,
      interests: (interestsOf.get(row.id) ?? []) as CatalogPlace["interests"],
      sources: sourcesOf.get(row.id) ?? [],
    })),
    menu.rows.map((row) => ({
      id: row.id,
      placeId: row.place_id,
      name: row.name,
      kind: row.kind,
      priceVnd: row.price_vnd,
    })),
    group(photos.rows, ({ url, attribution, license }) => ({
      url,
      attribution,
      license,
    })),
  );
}
