import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  CATEGORIES,
  INTERESTS,
  SOURCE_COVERS,
  isValidOpeningHours,
  type CatalogData,
  type CatalogMenuItem,
  type CatalogPlace,
  type CatalogSource,
  type Category,
  type MenuKind,
  type OpeningHours,
  type TravelMatrix,
  WEEKDAYS,
} from "./catalog.model.js";

export class CatalogDataError extends Error {
  constructor(path: string, reason: string) {
    super(`${path}: ${reason}`);
    this.name = "CatalogDataError";
  }
}

function fail(path: string, reason: string): never {
  throw new CatalogDataError(path, reason);
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    fail(path, "must be an object");
  }
  return value as Record<string, unknown>;
}

function array(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, "must be an array");
  return value as unknown[];
}

function string(value: unknown, path: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    fail(path, "must be a nonempty string");
  }
  return value as string;
}

function nullableString(value: unknown, path: string): string | null {
  return value === null ? null : string(value, path);
}

function integer(
  value: unknown,
  path: string,
  min = 0,
  max = 2_147_483_647,
): number {
  if (
    !Number.isInteger(value) ||
    (value as number) < min ||
    (value as number) > max
  ) {
    fail(path, `must be an integer from ${min} to ${max}`);
  }
  return value as number;
}

function coordinate(value: unknown, path: string, limit: number): number {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    Math.abs(value) > limit
  ) {
    fail(path, `must be a coordinate from -${limit} to ${limit}`);
  }
  return value as number;
}

function oneOf<T extends string>(
  value: unknown,
  path: string,
  options: readonly T[],
): T {
  if (typeof value !== "string" || !options.includes(value as T)) {
    fail(path, `must be one of ${options.join(", ")}`);
  }
  return value as T;
}

function strings(value: unknown, path: string): string[] {
  return array(value, path).map((entry, index) =>
    string(entry, `${path}[${index}]`),
  );
}

function enumArray<T extends string>(
  value: unknown,
  path: string,
  choices: readonly T[],
): T[] {
  return array(value, path).map((entry, index) =>
    oneOf(entry, `${path}[${index}]`, choices),
  );
}

function parsePlaces(value: unknown): CatalogPlace[] {
  const ids = new Set<string>();
  return array(value, "places").map((entry, index) => {
    const path = `places[${index}]`;
    const row = object(entry, path);
    const id = string(row.id, `${path}.id`);
    if (ids.has(id)) fail(`${path}.id`, `duplicate source ID ${id}`);
    ids.add(id);
    const hours = row.opening_hours;
    if (!isValidOpeningHours(hours)) {
      const day = WEEKDAYS.find((key) => {
        const periods = objectOrNull(hours)?.[key];
        return !isValidOpeningHours({
          ...Object.fromEntries(WEEKDAYS.map((weekday) => [weekday, []])),
          [key]: periods,
        });
      });
      fail(
        `${path}.opening_hours${day ? `.${day}` : ""}`,
        "invalid seven-day opening periods",
      );
    }
    const sources = array(row.sources, `${path}.sources`).map(
      (source, sourceIndex) => {
        const sourcePath = `${path}.sources[${sourceIndex}]`;
        const record = object(source, sourcePath);
        return {
          url: string(record.url, `${sourcePath}.url`),
          covers: enumArray(
            record.covers,
            `${sourcePath}.covers`,
            SOURCE_COVERS,
          ),
        } satisfies CatalogSource;
      },
    );
    if (sources.length === 0)
      fail(`${path}.sources`, "must have at least one source");
    const interests = enumArray(row.interests, `${path}.interests`, INTERESTS);
    const seenInterests = new Set<string>();
    interests.forEach((interest, interestIndex) => {
      if (seenInterests.has(interest)) {
        fail(
          `${path}.interests[${interestIndex}]`,
          `duplicate interest code ${interest}`,
        );
      }
      seenInterests.add(interest);
    });
    return {
      id,
      name: string(row.name, `${path}.name`),
      nameEn: nullableString(row.name_en, `${path}.name_en`),
      category: oneOf(row.category, `${path}.category`, CATEGORIES) as Category,
      categoryVi: string(row.category_vi, `${path}.category_vi`),
      district: string(row.district, `${path}.district`),
      address: string(row.address, `${path}.address`),
      lat: coordinate(row.lat, `${path}.lat`, 90),
      lon: coordinate(row.lon, `${path}.lon`, 180),
      coordPrecision: oneOf(row.coord_precision, `${path}.coord_precision`, [
        "poi",
        "street",
      ]),
      description: string(row.description, `${path}.description`),
      indoorOutdoor: oneOf(row.indoor_outdoor, `${path}.indoor_outdoor`, [
        "indoor",
        "outdoor",
      ]),
      ticketPriceVnd: integer(row.ticket_price_vnd, `${path}.ticket_price_vnd`),
      priceLevel: integer(row.price_level, `${path}.price_level`, 1, 4) as
        1 | 2 | 3 | 4,
      typicalDurationMin: integer(
        row.typical_duration_min,
        `${path}.typical_duration_min`,
        1,
      ),
      openingHours: Object.fromEntries(
        WEEKDAYS.map((day) => [
          day,
          (hours as OpeningHours)[day].map(([opens, closes]) => [
            opens,
            closes,
          ]),
        ]),
      ) as unknown as OpeningHours,
      openingHoursNote: nullableString(
        row.opening_hours_note,
        `${path}.opening_hours_note`,
      ),
      interests,
      sources,
    } satisfies CatalogPlace;
  });
}

function objectOrNull(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function parseMenus(
  value: unknown,
  placeIds: ReadonlySet<string>,
): CatalogMenuItem[] {
  const ids = new Set<string>();
  return array(value, "menu_items").map((entry, index) => {
    const path = `menu_items[${index}]`;
    const row = object(entry, path);
    const id = string(row.item_id, `${path}.item_id`);
    if (ids.has(id)) fail(`${path}.item_id`, `duplicate source ID ${id}`);
    ids.add(id);
    const placeId = string(row.place_id, `${path}.place_id`);
    if (!placeIds.has(placeId))
      fail(`${path}.place_id`, `unknown place ${placeId}`);
    return {
      id,
      placeId,
      name: string(row.name, `${path}.name`),
      kind: oneOf(row.kind, `${path}.kind`, [
        "ticket",
        "food",
        "drink",
        "service",
      ]) as MenuKind,
      priceVnd: integer(row.price_vnd, `${path}.price_vnd`),
    } satisfies CatalogMenuItem;
  });
}

function parseMatrix(
  value: unknown,
  placeIds: ReadonlySet<string>,
): TravelMatrix {
  const row = object(value, "travel_time_matrix");
  const unit = object(row.unit, "travel_time_matrix.unit");
  const ids = strings(row.place_ids, "travel_time_matrix.place_ids");
  if (
    ids.length !== placeIds.size ||
    new Set(ids).size !== ids.length ||
    ids.some((id) => !placeIds.has(id))
  ) {
    fail(
      "travel_time_matrix.place_ids",
      "must contain every place exactly once",
    );
  }
  const dimensions = ids.length;
  function grid(value: unknown, key: string): number[][] {
    const rows = array(value, `travel_time_matrix.${key}`);
    if (rows.length !== dimensions) {
      fail(`travel_time_matrix.${key}`, `must have ${dimensions} rows`);
    }
    return rows.map((rawRow, rowIndex) => {
      const path = `travel_time_matrix.${key}[${rowIndex}]`;
      const cells = array(rawRow, path);
      if (cells.length !== dimensions)
        fail(path, `must have ${dimensions} columns`);
      return cells.map((cell, columnIndex) => {
        const number = integer(cell, `${path}[${columnIndex}]`);
        if (rowIndex === columnIndex && number !== 0) {
          fail(`${path}[${columnIndex}]`, "diagonal must be zero");
        }
        if (key === "minutes" && rowIndex !== columnIndex && number === 0) {
          fail(`${path}[${columnIndex}]`, "travel time must be positive");
        }
        return number;
      });
    });
  }
  return {
    mode: oneOf(row.mode, "travel_time_matrix.mode", ["motorbike"]),
    unit: {
      minutes: oneOf(unit.minutes, "travel_time_matrix.unit.minutes", ["min"]),
      distance: oneOf(unit.distance, "travel_time_matrix.unit.distance", ["m"]),
    },
    method: string(row.method, "travel_time_matrix.method"),
    source: string(row.source, "travel_time_matrix.source"),
    computedAt: string(row.computed_at, "travel_time_matrix.computed_at"),
    placeIds: ids,
    minutes: grid(row.minutes, "minutes"),
    distanceM: grid(row.distance_m, "distance_m"),
  };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

export function parseCatalog(
  placesJson: unknown,
  menuJson: unknown,
  matrixJson: unknown,
): CatalogData {
  const places = parsePlaces(placesJson);
  const placeIds = new Set(places.map((place) => place.id));
  const menuItems = parseMenus(menuJson, placeIds);
  const menusByPlace = new Map<string, CatalogMenuItem[]>();
  for (const item of menuItems) {
    const items = menusByPlace.get(item.placeId) ?? [];
    items.push(item);
    menusByPlace.set(item.placeId, items);
  }
  for (const place of places) {
    if (!menusByPlace.get(place.id)?.length) {
      fail(`places ${place.id}`, "must have at least one menu item");
    }
  }
  const matrix = parseMatrix(matrixJson, placeIds);
  return deepFreeze({ places, menuItems, matrix });
}

function jsonFile(directory: string, name: string): unknown {
  try {
    return JSON.parse(readFileSync(join(directory, name), "utf8")) as unknown;
  } catch (cause) {
    throw new CatalogDataError(
      name,
      `could not read valid JSON: ${String(cause)}`,
    );
  }
}

export function loadCatalogFiles(directory: string): CatalogData {
  return parseCatalog(
    jsonFile(directory, "places.json"),
    jsonFile(directory, "menu_items.json"),
    jsonFile(directory, "travel_time_matrix.json"),
  );
}
