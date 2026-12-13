// The only place money is computed. See section 4 of docs/contract/eval.md.
// Pure: prices come from the catalog, never from the model or a request body.

import type { CatalogStore } from "../places/catalog.store.js";
import type { FieldError } from "../shared/problems.js";
import type { TripContext } from "../trips/trip.context.js";
import type { PlanStop } from "./plan.schema.js";
import { unknownItem, unknownPlace } from "./violations.js";

export interface PlanCost {
  readonly perPersonCost: Readonly<Record<string, number>>;
  readonly totalVnd: number;
}

export type CostResult =
  { ok: true; cost: PlanCost } | { ok: false; errors: FieldError[] };

export type ComputeCost = (
  stops: readonly PlanStop[],
  context: TripContext,
  catalog: CatalogStore,
) => CostResult;

// What each recipient of one menu line pays: menu price × qty.
interface Charge {
  readonly vndEach: bigint;
  readonly recipients: readonly string[]; // aliases
}

type Charges =
  { ok: true; charges: Charge[] } | { ok: false; errors: FieldError[] };

type TotalPerMember = Map<string, bigint>; // alias → VND

const MAX_VND = BigInt(Number.MAX_SAFE_INTEGER);

// Each recipient of a line pays menu price × qty. ticket_price_vnd is never
// added: admission is already a menu item. Members who choose nothing cost 0.
export const computeCost: ComputeCost = (stops, context, catalog) => {
  const priced = chargesFor(stops, catalog);
  if (!priced.ok) return priced;
  const members = context.participants.map(({ alias }) => alias);
  const totals = totalPerMember(priced.charges, members);
  return toResult(totals);
};

// Looks up every price once. An unknown place or item refuses the whole
// computation: there is no partial total.
function chargesFor(
  stops: readonly PlanStop[],
  catalog: CatalogStore,
): Charges {
  const charges: Charge[] = [];
  const errors: FieldError[] = [];
  stops.forEach((stop, i) => {
    if (!catalog.hasPlace(stop.place)) {
      errors.push(unknownPlace(i, stop.place));
      return;
    }
    stop.items.forEach((line, j) => {
      const price = catalog.priceOf(stop.place, line.item);
      if (price === undefined) {
        errors.push(unknownItem(i, j, stop.place, line.item));
        return;
      }
      const vndEach = BigInt(price) * BigInt(line.qty);
      charges.push({ vndEach, recipients: line.for });
    });
  });
  return errors.length > 0 ? { ok: false, errors } : { ok: true, charges };
}

// Every member starts at 0, so one who chooses nothing still appears.
function totalPerMember(
  charges: readonly Charge[],
  members: readonly string[],
): TotalPerMember {
  const totals: TotalPerMember = new Map();
  for (const alias of members) totals.set(alias, 0n);
  for (const { vndEach, recipients } of charges)
    for (const alias of recipients) {
      const before = totals.get(alias);
      // The plan schema only lets aliases of this run through.
      if (before === undefined)
        throw new Error("Recipient is not part of this run");
      totals.set(alias, before + vndEach);
    }
  return totals;
}

// Exact or refused, never rounded. No cost is negative, so a total that
// fits means every member fits too.
function toResult(totals: TotalPerMember): CostResult {
  const amounts = [...totals.values()];
  const total = amounts.reduce((sum, vnd) => sum + vnd, 0n);
  if (total > MAX_VND)
    return {
      ok: false,
      errors: [
        { pointer: "", detail: "The cost is too large to compute exactly." },
      ],
    };
  const perPerson = [...totals].map(([alias, vnd]) => [alias, Number(vnd)]);
  const perPersonCost = Object.fromEntries(perPerson);
  return { ok: true, cost: { perPersonCost, totalVnd: Number(total) } };
}
