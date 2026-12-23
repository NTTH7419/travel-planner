// The one item the agent orders for everybody at a place, and whether the
// group can pay for it at all.

import type {
  CatalogMenuItem,
  CatalogPlace,
  Category,
} from "../places/catalog.model.js";
import type { CatalogStore } from "../places/catalog.store.js";
import type { TripContext } from "../trips/trip.context.js";

// The cheapest of the items a visitor would order there. A tie goes to the
// lower item id, so the same input always gives the same plan.
export function usualItemAt(
  placeId: string,
  catalog: CatalogStore,
): CatalogMenuItem | undefined {
  const place = catalog.place(placeId);
  if (!place) return undefined;
  const menu = catalog.menuForPlace(placeId);
  const choices = usualItemsOf(place, menu);
  const sorted = [...choices].sort(cheaperFirst);
  return sorted[0];
}

// Whether every member could pay for a visit, with nothing else that day. It
// only keeps places nobody could plan out of the proposal: the validator
// still checks each cap and the total over the whole schedule.
export function canAfford(
  placeId: string,
  context: TripContext,
  catalog: CatalogStore,
): boolean {
  const usual = usualItemAt(placeId, catalog);
  if (!usual) return false;
  return usual.priceVnd <= mostEachCanPay(context);
}

function mostEachCanPay({ budget, participants }: TripContext): number {
  if (budget.mode === "individual") return budget.amountVnd;
  const caps = participants.map(({ capVnd }) => capVnd ?? Infinity);
  const equalShare = budget.totalBudgetVnd / participants.length;
  return Math.min(equalShare, ...caps);
}

const CHILD_ITEM = /trẻ em/i;
const SERVES_MEALS: readonly Category[] = ["restaurant", "street_food"];

// Where there is a ticket at the adult price, that ticket: the cheapest one
// is often for children or students, and the plan does not know who is one.
// Elsewhere, nothing sold for children, such as a child's buffet.
function usualItemsOf(
  place: CatalogPlace,
  menu: readonly CatalogMenuItem[],
): readonly CatalogMenuItem[] {
  const adultTickets = menu.filter(
    ({ kind, priceVnd }) =>
      kind === "ticket" && priceVnd === place.ticketPriceVnd,
  );
  if (adultTickets.length > 0) return adultTickets;
  const forAdults = menu.filter(({ name }) => !CHILD_ITEM.test(name));
  if (forAdults.length > 0) return mainItemsOf(place, forAdults);
  return mainItemsOf(place, menu);
}

// Where people go to eat, food and not a glass of iced tea. Otherwise
// anything but a service such as motorbike parking or a camera fee, which is
// what you pay on top of a visit. A place whose menu has only services, such
// as a workshop, keeps them.
function mainItemsOf(
  place: CatalogPlace,
  menu: readonly CatalogMenuItem[],
): readonly CatalogMenuItem[] {
  const food = menu.filter(({ kind }) => kind === "food");
  if (SERVES_MEALS.includes(place.category) && food.length > 0) return food;
  const main = menu.filter(({ kind }) => kind !== "service");
  if (main.length > 0) return main;
  return menu;
}

// Prices are only compared, never added: money is compute_cost's job.
function cheaperFirst(left: CatalogMenuItem, right: CatalogMenuItem): number {
  if (left.priceVnd < right.priceVnd) return -1;
  if (left.priceVnd > right.priceVnd) return 1;
  return left.id.localeCompare(right.id);
}
