// validate_plan: every schedule rule, shared by the agent, the CLI and Save v2.
// Rules, codes and pointers: docs/contract/eval.md, section 5.
// The PA#2 stub in src/plans/plan.validator.ts stays with Save v1.

import type { CatalogStore } from "../places/catalog.store.js";
import type { FieldError } from "../shared/problems.js";
import type { TripContext } from "../trips/trip.context.js";
import type { WeatherForecast } from "../weather/weather.model.js";
import type { PlanStop } from "./plan.schema.js";

export type ViolationCode =
  | "unknown-place"
  | "place-not-candidate"
  | "unknown-item"
  | "no-item"
  | "outside-request"
  | "closed"
  | "travel-time"
  | "rain"
  | "over-member-cap"
  | "over-group-total"
  | "empty-day";

export interface Violation extends FieldError {
  code: ViolationCode;
  alias?: string; // Save turns it into a numeric userId
  date?: string;
}

// An empty list means the schedule follows every rule.
export type ValidatePlan = (
  stops: readonly PlanStop[],
  context: TripContext,
  catalog: CatalogStore,
  forecast: WeatherForecast,
) => Violation[];

// Placeholder until E2. It throws instead of returning an empty list, because
// an empty list would let Save accept any schedule.
export const validatePlan: ValidatePlan = () => {
  throw new Error("validatePlan is not implemented yet");
};
