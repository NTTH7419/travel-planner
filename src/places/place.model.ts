// One ready catalog release as the Places API reads it. Pure: no store, no
// HTTP. docs/contract/places.md defines the shapes.

import { Buffer } from "node:buffer";
import type { CatalogMenuItem, CatalogPlace } from "./catalog.model.js";

export interface DatasetVersion {
  readonly id: number;
  readonly label: string;
  readonly publisherVersion: string | null;
  readonly checkedAt: string;
}

export interface Photo {
  readonly url: string;
  readonly attribution: string;
  readonly license: string;
}

export interface CatalogRelease {
  readonly version: DatasetVersion;
  // In exact ordinal ID order, like PostgreSQL's C collation.
  readonly places: readonly CatalogPlace[];
  readonly byId: ReadonlyMap<string, CatalogPlace>;
  // Each place's complete menu, in ordinal item-ID order.
  readonly menus: ReadonlyMap<string, readonly CatalogMenuItem[]>;
  // Each place's photos in display order; absent means none.
  readonly photos: ReadonlyMap<string, readonly Photo[]>;
}

// Code-point order for any string; for ASCII IDs it is SQL COLLATE "C".
export function ordinal(left: string, right: string): number {
  return Buffer.compare(Buffer.from(left, "utf8"), Buffer.from(right, "utf8"));
}

export function buildRelease(
  version: DatasetVersion,
  places: readonly CatalogPlace[],
  menuItems: readonly CatalogMenuItem[],
  photos: ReadonlyMap<string, readonly Photo[]> = new Map(),
): CatalogRelease {
  const menus = new Map<string, CatalogMenuItem[]>();
  for (const item of menuItems) {
    const list = menus.get(item.placeId) ?? [];
    list.push(item);
    menus.set(item.placeId, list);
  }
  for (const list of menus.values())
    list.sort((left, right) => ordinal(left.id, right.id));
  const sorted = [...places].sort((left, right) => ordinal(left.id, right.id));
  return {
    version,
    places: sorted,
    byId: new Map(sorted.map((place) => [place.id, place])),
    menus,
    photos,
  };
}

// Search-only folding: NFC, lowercase, strip combining marks, đ to d.
export function foldName(text: string): string {
  return text
    .normalize("NFC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/đ/g, "d");
}
