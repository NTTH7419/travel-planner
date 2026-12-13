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

// A plan's lines split in two: the ones the catalog can price, and the
// unknown places and items it cannot. A plan can have both at once.
interface PricedLines {
  readonly known: Charge[];
  readonly unknown: FieldError[];
}

// Spending in exact VND, before any conversion to number.
export interface Spending {
  readonly perMember: ReadonlyMap<string, bigint>; // alias → VND
  readonly total: bigint; // the sum of every member
}

const MAX_VND = BigInt(Number.MAX_SAFE_INTEGER);

// Each recipient of a line pays menu price × qty. ticket_price_vnd is never
// added: admission is already a menu item. Members who choose nothing cost 0.
//
// For Save and the compute_cost tool: an unknown place or item refuses the
// whole computation, so a partial total is never stored or shown.
export const computeCost: ComputeCost = (stops, context, catalog) => {
  const lines = priceLines(stops, catalog);
  if (lines.unknown.length > 0) return { ok: false, errors: lines.unknown };
  const spending = spendingOf(lines.known, context);
  return toResult(spending);
};

// For the budget rules of the validator: the known lines still count when
// some are unknown, so a plan over budget is reported alongside its unknown
// items (section 5). The validator only compares this with the limits.
export function knownSpending(
  stops: readonly PlanStop[],
  context: TripContext,
  catalog: CatalogStore,
): Spending {
  const lines = priceLines(stops, catalog);
  return spendingOf(lines.known, context);
}

// Looks up every price once.
function priceLines(
  stops: readonly PlanStop[],
  catalog: CatalogStore,
): PricedLines {
  const known: Charge[] = [];
  const unknown: FieldError[] = [];
  stops.forEach((stop, i) => {
    if (!catalog.hasPlace(stop.place)) {
      unknown.push(unknownPlace(i, stop.place));
      return;
    }
    stop.items.forEach((line, j) => {
      const price = catalog.priceOf(stop.place, line.item);
      if (price === undefined) {
        unknown.push(unknownItem(i, j, stop.place, line.item));
        return;
      }
      const vndEach = BigInt(price) * BigInt(line.qty);
      known.push({ vndEach, recipients: line.for });
    });
  });
  return { known, unknown };
}

function spendingOf(
  charges: readonly Charge[],
  context: TripContext,
): Spending {
  const members = context.participants.map(({ alias }) => alias);
  const perMember = totalPerMember(charges, members);
  const amounts = [...perMember.values()];
  const total = amounts.reduce((sum, vnd) => sum + vnd, 0n);
  return { perMember, total };
}

// Every member starts at 0, so one who chooses nothing still appears.
function totalPerMember(
  charges: readonly Charge[],
  members: readonly string[],
): Map<string, bigint> {
  const totals = new Map<string, bigint>();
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
function toResult({ perMember, total }: Spending): CostResult {
  if (total > MAX_VND)
    return {
      ok: false,
      errors: [
        { pointer: "", detail: "The cost is too large to compute exactly." },
      ],
    };
  const perPerson = [...perMember].map(([alias, vnd]) => [alias, Number(vnd)]);
  const perPersonCost = Object.fromEntries(perPerson);
  return { ok: true, cost: { perPersonCost, totalVnd: Number(total) } };
}
