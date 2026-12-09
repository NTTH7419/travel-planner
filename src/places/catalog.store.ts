import type {
  CatalogData,
  CatalogPlace,
  CatalogMenuItem,
} from "./catalog.model.js";

export interface StoredPlace extends Omit<CatalogPlace, "id"> {
  readonly id: number;
  readonly sourceId: string;
}

export interface StoredMenuItem extends Omit<
  CatalogMenuItem,
  "id" | "placeId"
> {
  readonly id: number;
  readonly sourceId: string;
  readonly placeId: number;
}

export interface CatalogIds {
  readonly places: ReadonlyMap<string, number>;
  readonly menuItems: ReadonlyMap<string, number>;
}

// These IDs are a deterministic offline fixture, not a formula for database
// IDs. A DB adapter supplies its own persisted source-to-ID maps.
export function offlineCatalogIds(data: CatalogData): CatalogIds {
  return {
    places: new Map(
      data.places
        .map((place) => place.id)
        .sort()
        .map((id, index) => [id, 1001 + index]),
    ),
    menuItems: new Map(
      data.menuItems
        .map((item) => item.id)
        .sort()
        .map((id, index) => [id, 10001 + index]),
    ),
  };
}

function checkedIds(
  sources: readonly string[],
  ids: ReadonlyMap<string, number>,
  label: string,
): void {
  if (ids.size !== sources.length)
    throw new Error(`${label} IDs must cover exactly the catalog`);
  const seen = new Set<number>();
  for (const sourceId of sources) {
    const id = ids.get(sourceId);
    if (
      id === undefined ||
      !Number.isInteger(id) ||
      id < 1 ||
      id > 2_147_483_647 ||
      seen.has(id)
    ) {
      throw new Error(
        `${label} ID missing, invalid or repeated for ${sourceId}`,
      );
    }
    seen.add(id);
  }
}

export class CatalogStore {
  private readonly byId = new Map<number, StoredPlace>();
  private readonly bySourceId = new Map<string, StoredPlace>();
  private readonly menus = new Map<number, StoredMenuItem[]>();
  private readonly matrixIndex = new Map<number, number>();
  private readonly placesById: readonly StoredPlace[];

  constructor(
    private readonly data: CatalogData,
    ids: CatalogIds = offlineCatalogIds(data),
  ) {
    checkedIds(
      data.places.map((place) => place.id),
      ids.places,
      "place",
    );
    checkedIds(
      data.menuItems.map((item) => item.id),
      ids.menuItems,
      "menu",
    );
    for (const place of data.places) {
      const { id: sourceId, ...fields } = place;
      const stored = Object.freeze({
        ...fields,
        id: ids.places.get(sourceId)!,
        sourceId,
      });
      this.byId.set(stored.id, stored);
      this.bySourceId.set(sourceId, stored);
      this.menus.set(stored.id, []);
    }
    for (const item of data.menuItems) {
      const { id: sourceId, placeId: placeSourceId, ...fields } = item;
      const placeId = ids.places.get(placeSourceId)!;
      const stored = Object.freeze({
        ...fields,
        id: ids.menuItems.get(sourceId)!,
        sourceId,
        placeId,
      });
      this.menus.get(placeId)!.push(stored);
    }
    for (const items of this.menus.values()) Object.freeze(items);
    data.matrix.placeIds.forEach((sourceId, index) => {
      this.matrixIndex.set(ids.places.get(sourceId)!, index);
    });
    this.placesById = Object.freeze(
      [...this.byId.values()].sort((a, b) => a.id - b.id),
    );
  }

  allPlaces(): readonly StoredPlace[] {
    return this.placesById;
  }
  place(id: number): StoredPlace | undefined {
    return this.byId.get(id);
  }
  placeBySourceId(sourceId: string): StoredPlace | undefined {
    return this.bySourceId.get(sourceId);
  }
  hasPlace(id: number): boolean {
    return this.byId.has(id);
  }
  menuForPlace(placeId: number): readonly StoredMenuItem[] {
    return this.menus.get(placeId) ?? [];
  }
  priceOf(placeId: number, itemId: number): number | undefined {
    return this.menus.get(placeId)?.find((item) => item.id === itemId)
      ?.priceVnd;
  }
  travelTime(
    fromPlaceId: number,
    toPlaceId: number,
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
