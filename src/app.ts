// Builds the in-memory app for tests and local work: fresh stores and each
// domain's routes. Each call returns an independent instance, so tests can
// start clean. The public deployment uses deployed-app.ts instead.

import type { FastifyInstance } from "fastify";
import { registerApi } from "./api.js";
import { seedTokens } from "./auth/auth.tokens.js";
import { seededTokens } from "./auth/authenticate.js";
import { seedGroups } from "./groups/group.store.js";
import { seedLegacyGroups } from "./groups/legacy-group.store.js";
import { FilePlaceCatalog } from "./places/place-catalog.store.js";
import { seedPlaces } from "./places/place.store.js";
import { FileReleaseStore } from "./places/release.store.js";
import type { Plan } from "./plans/plan.model.js";
import { planRoutes } from "./plans/plan.routes.js";
import { PlanService } from "./plans/plan.service.js";
import { seedPlans } from "./plans/plan.store.js";
import { seedProfiles } from "./profile/profile.store.js";
import { createHttpApp } from "./shared/http.js";
import { IdempotencyStore } from "./shared/idempotency.js";
import { seedTrips } from "./trips/trip.store.js";

export interface AppOptions {
  // The clock behind every timestamp and expiry. Tests may pass a fixed one.
  now?: () => Date;
}

export function createApp(options: AppOptions = {}): FastifyInstance {
  const app = createHttpApp();

  const now = options.now ?? (() => new Date());
  const profiles = seedProfiles();
  registerApi(app, {
    authenticate: seededTokens(seedTokens()),
    releases: new FileReleaseStore(),
    places: new FilePlaceCatalog(),
    profiles,
    groups: seedGroups((userId) => profiles.nameOf(userId)),
    trips: seedTrips(),
    now,
    publicOrigin: "https://travel-planner.example",
  });

  // Save v1 keeps its own PA#2 fixtures.
  const plans = new PlanService({
    plans: seedPlans(),
    groups: seedLegacyGroups(),
    places: seedPlaces(),
    savedKeys: new IdempotencyStore<Plan>(),
    now,
  });

  // Plugins load on app.ready(), which listen() and inject() call for us.
  app.register(planRoutes, {
    prefix: "/v1",
    tokens: seedTokens(),
    service: plans,
  });

  return app;
}
