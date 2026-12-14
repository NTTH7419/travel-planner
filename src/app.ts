// Builds the in-memory app for tests and local work: fresh stores and each
// domain's routes. Each call returns an independent instance, so tests can
// start clean. The public deployment uses deployed-app.ts instead.

import type { FastifyInstance } from "fastify";
import { seedTokens } from "./auth/auth.tokens.js";
import { seedGroups } from "./groups/group.store.js";
import { seedPlaces } from "./places/place.store.js";
import type { Plan } from "./plans/plan.model.js";
import { planRoutes } from "./plans/plan.routes.js";
import { PlanService } from "./plans/plan.service.js";
import { seedPlans } from "./plans/plan.store.js";
import { createHttpApp } from "./shared/http.js";
import { IdempotencyStore } from "./shared/idempotency.js";

export interface AppOptions {
  // The clock used for savedAt. Tests may pass a fixed one.
  now?: () => Date;
}

export function createApp(options: AppOptions = {}): FastifyInstance {
  const app = createHttpApp();

  const plans = new PlanService({
    plans: seedPlans(),
    groups: seedGroups(),
    places: seedPlaces(),
    savedKeys: new IdempotencyStore<Plan>(),
    now: options.now ?? (() => new Date()),
  });

  // Plugins load on app.ready(), which listen() and inject() call for us.
  app.register(planRoutes, {
    prefix: "/v1",
    tokens: seedTokens(),
    service: plans,
  });

  return app;
}
