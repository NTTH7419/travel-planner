// Catalog search, filter metadata and place details (docs/contract/places.md).
// Releases are immutable, so every filter runs over one loaded release and
// behaves the same on the file fixture and on PostgreSQL.

import { ProblemError } from "../shared/problem-error.js";
import { WEEKDAYS, type CatalogPlace } from "./catalog.model.js";
import { overlapsOpening } from "./opening-hours.js";
import type { PlaceCatalogStore } from "./place-catalog.store.js";
import {
  foldName,
  ordinal,
  type CatalogRelease,
  type Photo,
} from "./place.model.js";
import {
  parseSearchQuery,
  parseVersionQuery,
  type PriceRange,
  type SearchQuery,
} from "./place.query.js";

const inRange = (value: number, { min, max }: PriceRange) =>
  (min === undefined || value >= min) && (max === undefined || value <= max);

const hasBounds = ({ min, max }: PriceRange) =>
  min !== undefined || max !== undefined;

function extrema(values: readonly number[]) {
  return { minVnd: Math.min(...values), maxVnd: Math.max(...values) };
}

export class PlaceService {
  constructor(private readonly catalog: PlaceCatalogStore) {}

  async search(query: unknown) {
    const request = parseSearchQuery(query);
    const release = await this.resolve(request.datasetVersionId);
    const matches = release.places.filter((place) =>
      this.matches(release, place, request),
    );
    const start = (request.page - 1) * request.pageSize;
    return {
      items: matches
        .slice(start, start + request.pageSize)
        .map((place) => summary(release, place)),
      page: request.page,
      pageSize: request.pageSize,
      total: matches.length,
      datasetVersion: release.version,
    };
  }

  async filters(query: unknown) {
    const release = await this.resolve(parseVersionQuery(query));
    const labels = new Map<string, string>();
    for (const place of release.places)
      if (!labels.has(place.category))
        labels.set(place.category, place.categoryVi);
    const districts = new Set(
      release.places.map((place) => place.district.normalize("NFC")),
    );
    return {
      datasetVersion: release.version,
      categories: [...labels]
        .sort(([left], [right]) => ordinal(left, right))
        .map(([value, label]) => ({ value, label })),
      districts: [...districts].sort(ordinal),
      priceLevels: [
        ...new Set(release.places.map((place) => place.priceLevel)),
      ].sort((left, right) => left - right),
      ticketPriceBounds: extrema(
        release.places.map((place) => place.ticketPriceVnd),
      ),
      menuPriceBounds: extrema(
        [...release.menus.values()].flat().map((item) => item.priceVnd),
      ),
      weekdays: [...WEEKDAYS],
      timeZone: "Asia/Ho_Chi_Minh",
      timeRange: {
        fromMin: "00:00",
        fromMax: "23:59",
        toMin: "00:00",
        toMax: "24:00",
        stepMinutes: 1,
        match: "overlap",
      },
    };
  }

  async detail(placeId: string, query: unknown) {
    const release = await this.resolve(parseVersionQuery(query));
    const place = release.byId.get(placeId);
    if (!place) throw new ProblemError("not-found", "No such place");
    return {
      ...summary(release, place),
      datasetVersion: release.version,
      description: place.description,
      openingHours: place.openingHours,
      openingHoursNote: place.openingHoursNote,
      interests: place.interests,
      sources: place.sources,
      photos: photosOf(release, place.id),
      menu: (release.menus.get(place.id) ?? []).map((item) => ({
        itemId: item.id,
        name: item.name,
        kind: item.kind,
        priceVnd: item.priceVnd,
      })),
    };
  }

  // An explicit version that is absent or not ready is 404; with no version,
  // a missing active release is a configuration fault, so 500.
  private async resolve(id: number | undefined): Promise<CatalogRelease> {
    if (id !== undefined) {
      const release = await this.catalog.release(id);
      if (!release)
        throw new ProblemError("not-found", "No such dataset version");
      return release;
    }
    const active = await this.catalog.active();
    const release =
      active === undefined ? undefined : await this.catalog.release(active);
    if (!release) throw new Error("No active ready catalog release");
    return release;
  }

  private matches(
    release: CatalogRelease,
    place: CatalogPlace,
    request: SearchQuery,
  ): boolean {
    if (request.category && place.category !== request.category) return false;
    if (
      request.district !== undefined &&
      place.district.normalize("NFC") !== request.district
    )
      return false;
    if (
      request.priceLevel !== undefined &&
      place.priceLevel !== request.priceLevel
    )
      return false;
    if (!inRange(place.ticketPriceVnd, request.ticketPrice)) return false;
    if (hasBounds(request.menuPrice)) {
      const menu = release.menus.get(place.id) ?? [];
      if (!menu.some((item) => inRange(item.priceVnd, request.menuPrice)))
        return false;
    }
    if (request.q !== undefined) {
      const needle = foldName(request.q);
      const names = [place.name, place.nameEn].filter(
        (name): name is string => name !== null,
      );
      if (!names.some((name) => foldName(name).includes(needle))) return false;
    }
    if (request.open) {
      const { weekday, from, to } = request.open;
      if (!overlapsOpening(place.openingHours, weekday, from, to)) return false;
    }
    return true;
  }
}

function photosOf(release: CatalogRelease, placeId: string): readonly Photo[] {
  return release.photos.get(placeId) ?? [];
}

function summary(release: CatalogRelease, place: CatalogPlace) {
  return {
    id: place.id,
    name: place.name,
    nameEn: place.nameEn,
    category: place.category,
    categoryVi: place.categoryVi,
    district: place.district,
    address: place.address,
    lat: place.lat,
    lon: place.lon,
    coordPrecision: place.coordPrecision,
    indoorOutdoor: place.indoorOutdoor,
    ticketPriceVnd: place.ticketPriceVnd,
    priceLevel: place.priceLevel,
    typicalDurationMin: place.typicalDurationMin,
    menuItemCount: (release.menus.get(place.id) ?? []).length,
    thumbnail: photosOf(release, place.id)[0] ?? null,
  };
}
