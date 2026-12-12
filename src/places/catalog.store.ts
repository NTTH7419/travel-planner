import { Buffer } from "node:buffer";
import type {
  CatalogData,
  CatalogPlace,
  CatalogMenuItem,
} from "./catalog.model.js";

// One instance represents exactly one catalog release. Callers select that
// release before constructing/using the store; IDs never select a different one.
export class CatalogStore {
  private readonly byId = new Map<string, CatalogPlace>();
  private readonly menus = new Map<string, readonly CatalogMenuItem[]>();
  private readonly matrixIndex = new Map<string, number>();
  private readonly placesById: readonly CatalogPlace[];

  constructor(private readonly data: CatalogData) {
    for (const place of data.places) this.byId.set(place.id, place);
    const menus = new Map<string, CatalogMenuItem[]>();
    for (const item of data.menuItems) {
      const items = menus.get(item.placeId) ?? [];
      items.push(item);
      menus.set(item.placeId, items);
    }
    for (const [placeId, items] of menus) {
      this.menus.set(placeId, Object.freeze(items.sort(compareId)));
    }
    data.matrix.placeIds.forEach((id, index) => {
      this.matrixIndex.set(id, index);
    });
    this.placesById = Object.freeze([...data.places].sort(compareId));
  }

  allPlaces(): readonly CatalogPlace[] {
    return this.placesById;
  }
  place(id: string): CatalogPlace | undefined {
    return this.byId.get(id);
  }
  hasPlace(id: string): boolean {
    return this.byId.has(id);
  }
  menuForPlace(placeId: string): readonly CatalogMenuItem[] {
    return this.menus.get(placeId) ?? [];
  }
  priceOf(placeId: string, itemId: string): number | undefined {
    return this.menus.get(placeId)?.find((item) => item.id === itemId)
      ?.priceVnd;
  }
  travelTime(
    fromPlaceId: string,
    toPlaceId: string,
  ): { minutes: number; distanceM: number } | undefined {
    const from = this.matrixIndex.get(fromPlaceId);
    const to = this.matrixIndex.get(toPlaceId);
    if (from === undefined || to === undefined) return undefined;
    return {
      minutes: this.data.matrix.minutes[from]![to]!,
      distanceM: this.data.matrix.distanceM[from]![to]!,
    };
  }
}

// Original IDs are opaque strings; numeric suffixes and locale collation
// must not change their order. Published IDs are ASCII, matching SQL COLLATE C.
function compareId(left: { id: string }, right: { id: string }): number {
  return Buffer.compare(
    Buffer.from(left.id, "utf8"),
    Buffer.from(right.id, "utf8"),
  );
}
