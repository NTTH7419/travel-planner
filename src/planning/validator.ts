// validate_plan: every schedule rule, shared by the agent, the CLI and Save v2.
// Rules, codes and pointers: docs/contract/eval.md, section 5.
// The PA#2 stub in src/plans/plan.validator.ts stays with Save v1.

import type { CatalogStore } from "../places/catalog.store.js";
import type { TripContext } from "../trips/trip.context.js";
import type { WeatherForecast } from "../weather/weather.model.js";
import type { PlanStop } from "./plan.schema.js";
import { closedViolations } from "./rules/closed.js";
import { emptyDayViolations } from "./rules/empty-day.js";
import { itemViolations } from "./rules/items.js";
import { rainViolations } from "./rules/rain.js";
import { referenceViolations } from "./rules/references.js";
import { outsideRequestViolations } from "./rules/outside-request.js";
import { overGroupTotalViolations } from "./rules/over-group-total.js";
import { overMemberCapViolations } from "./rules/over-member-cap.js";
import { travelTimeViolations } from "./rules/travel-time.js";
import type { Rule } from "./rules/rule.js";
import type { Violation } from "./violations.js";

export type { Violation, ViolationCode } from "./violations.js";

// An empty list means the schedule follows every rule.
export type ValidatePlan = (
  stops: readonly PlanStop[],
  context: TripContext,
  catalog: CatalogStore,
  forecast: WeatherForecast,
) => Violation[];

// The rules of section 5, in the order they report. Each one reports on its
// own and never changes or reorders the stops. Save must not ship before
// every rule in section 5 is listed here.
const RULES: readonly Rule[] = [
  referenceViolations,
  itemViolations,
  outsideRequestViolations,
  emptyDayViolations,
  closedViolations,
  travelTimeViolations,
  overMemberCapViolations,
  overGroupTotalViolations,
  rainViolations,
];

export const validatePlan: ValidatePlan = (
  stops,
  context,
  catalog,
  forecast,
) => {
  const input = { stops, context, catalog, forecast };
  return RULES.flatMap((rule) => rule(input));
};
