// compute_cost: the only place in the product where money is added up.
// Rules: docs/contract/eval.md, section 4.

import type { CatalogStore } from "../places/catalog.store.js";
import type { FieldError } from "../shared/problems.js";
import type { TripContext } from "../trips/trip.context.js";
import type { PlanStop } from "./plan.schema.js";

export interface PlanCost {
  // Every participant by alias, zero included.
  readonly perPersonCost: Readonly<Record<string, number>>;
  readonly totalVnd: number;
}

// An unknown place or item gives errors, never a partial total.
export type CostResult =
  { ok: true; cost: PlanCost } | { ok: false; errors: FieldError[] };

export type ComputeCost = (
  stops: readonly PlanStop[],
  context: TripContext,
  catalog: CatalogStore,
) => CostResult;

// Placeholder until E1. It throws so that nobody can mistake it for a result.
export const computeCost: ComputeCost = () => {
  throw new Error("computeCost is not implemented yet");
};
