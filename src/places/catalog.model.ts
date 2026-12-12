export const WEEKDAYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export type OpeningPeriod = readonly [string, string];
export type OpeningHours = Readonly<Record<Weekday, readonly OpeningPeriod[]>>;

export const CATEGORIES = [
  "art_culture",
  "cafe",
  "entertainment",
  "landmark",
  "market",
  "museum",
  "nightlife",
  "park_nature",
  "religious_site",
  "restaurant",
  "shopping_mall",
  "street_food",
] as const;
export type Category = (typeof CATEGORIES)[number];
export type MenuKind = "ticket" | "food" | "drink" | "service";
export const INTERESTS = [
  "history",
  "culture",
  "art",
  "architecture",
  "religion",
  "nature",
  "photography",
  "food",
  "street_food",
  "cafe",
  "nightlife",
  "shopping",
  "entertainment",
  "local_life",
  "family",
  "music",
  "view",
] as const;
export const SOURCE_COVERS = [
  "hours",
  "prices",
  "menu",
  "address",
  "status",
] as const;

export interface CatalogSource {
  readonly url: string;
  readonly covers: readonly (typeof SOURCE_COVERS)[number][];
}

export interface CatalogPlace {
  readonly id: string;
  readonly name: string;
  readonly nameEn: string | null;
  readonly category: Category;
  readonly categoryVi: string;
  readonly district: string;
  readonly address: string;
  readonly lat: number;
  readonly lon: number;
  readonly coordPrecision: "poi" | "street";
  readonly description: string;
  readonly indoorOutdoor: "indoor" | "outdoor";
  readonly ticketPriceVnd: number;
  readonly priceLevel: 1 | 2 | 3 | 4;
  readonly typicalDurationMin: number;
  readonly openingHours: OpeningHours;
  readonly openingHoursNote: string | null;
  readonly interests: readonly (typeof INTERESTS)[number][];
  readonly sources: readonly CatalogSource[];
}

export interface CatalogMenuItem {
  readonly id: string;
  readonly placeId: string;
  readonly name: string;
  readonly kind: MenuKind;
  readonly priceVnd: number;
}

export interface TravelMatrix {
  readonly mode: "motorbike";
  readonly unit: Readonly<{ minutes: "min"; distance: "m" }>;
  readonly method: string;
  readonly source: string;
  readonly computedAt: string;
  readonly placeIds: readonly string[];
  readonly minutes: readonly (readonly number[])[];
  readonly distanceM: readonly (readonly number[])[];
}

export interface CatalogData {
  readonly places: readonly CatalogPlace[];
  readonly menuItems: readonly CatalogMenuItem[];
  readonly matrix: TravelMatrix;
}

export function clockMinute(value: unknown, extended: boolean): number | null {
  if (typeof value !== "string" || !/^\d{2}:\d{2}$/.test(value)) return null;
  const hours = Number(value.slice(0, 2));
  const minutes = Number(value.slice(3));
  if (minutes > 59 || hours > (extended ? 26 : 23)) return null;
  if (extended && hours === 26 && minutes !== 0) return null;
  return hours * 60 + minutes;
}

export function isValidOpeningHours(value: unknown): value is OpeningHours {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return false;
  const hours = value as Record<string, unknown>;
  if (Object.keys(hours).length !== WEEKDAYS.length) return false;
  return WEEKDAYS.every((day) => {
    const periods = hours[day];
    if (!Array.isArray(periods)) return false;
    const checked: { open: number; close: number }[] = [];
    for (const period of periods) {
      if (!Array.isArray(period) || period.length !== 2) return false;
      const open = clockMinute(period[0], false);
      const close = clockMinute(period[1], true);
      if (open === null || close === null || close <= open) return false;
      checked.push({ open, close });
    }
    checked.sort((left, right) => left.open - right.open);
    return checked.every(
      (period, index) =>
        index === 0 || period.open >= checked[index - 1]!.close,
    );
  });
}

// A defensive gate for file adapters and agent tools. Published releases
// validate this at import, so it is not an HTTP catalog filter.
export function isCandidate(place: unknown, menuItems: unknown): boolean {
  if (typeof place !== "object" || place === null || Array.isArray(place))
    return false;
  const candidate = place as Record<string, unknown>;
  const price = candidate.ticketPriceVnd;
  if (
    !Number.isInteger(price) ||
    (price as number) < 0 ||
    (price as number) > 2_147_483_647
  )
    return false;
  const openingHours = candidate.openingHours;
  if (!isValidOpeningHours(openingHours)) return false;
  if (!WEEKDAYS.some((day) => openingHours[day].length > 0)) return false;
  return (
    Array.isArray(menuItems) &&
    menuItems.length > 0 &&
    menuItems.every((item: unknown) => {
      if (typeof item !== "object" || item === null || Array.isArray(item))
        return false;
      const itemPrice = (item as Record<string, unknown>).priceVnd;
      return (
        Number.isInteger(itemPrice) &&
        (itemPrice as number) >= 0 &&
        (itemPrice as number) <= 2_147_483_647
      );
    })
  );
}
