// The shape every validator rule shares. Rules take one object, so each one
// names only what it reads.

import type { CatalogStore } from "../../places/catalog.store.js";
import type { TripContext } from "../../trips/trip.context.js";
import type { WeatherForecast } from "../../weather/weather.model.js";
import type { PlanStop } from "../plan.schema.js";
import type { Violation } from "../violations.js";

export interface RuleInput {
  readonly stops: readonly PlanStop[];
  readonly context: TripContext;
  readonly catalog: CatalogStore;
  readonly forecast: WeatherForecast;
}

export type Rule = (input: RuleInput) => Violation[];
