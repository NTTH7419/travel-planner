// Builds the in-memory app for tests and local work: fresh stores and each
// domain's routes. Each call returns an independent instance, so tests can
// start clean. The public deployment uses deployed-app.ts instead.

import type { FastifyInstance } from "fastify";
import { createAgent, type Agent } from "./agent/agent.js";
import type { ModelClient } from "./agent/model.js";
import { OfflineModel } from "./agent/offline-model.js";
import { registerApi } from "./api.js";
import { seedAccountTokens, seedTokens } from "./auth/auth.tokens.js";
import { seededTokens } from "./auth/authenticate.js";
import { MemoryCompanionStore } from "./companions/companion.store.js";
import { OfflineMatchModel } from "./companions/offline-match-model.js";
import { seedGroups } from "./groups/group.store.js";
import { seedLegacyGroups } from "./groups/legacy-group.store.js";
import { FilePlaceCatalog } from "./places/place-catalog.store.js";
import {
  PUBLISHED_DATA,
  publishedCatalog,
} from "./places/published-catalog.js";
import { seedPlaces } from "./places/place.store.js";
import { FileReleaseStore, PUBLISHED_RELEASE } from "./places/release.store.js";
import type { Plan } from "./plans/plan.model.js";
import { planRoutes } from "./plans/plan.routes.js";
import { PlanService } from "./plans/plan.service.js";
import { seedPlans } from "./plans/plan.store.js";
import { MemoryPostStore } from "./posts/post.store.js";
import { MemoryPlanningStore } from "./plans/planning.memory-store.js";
import { seedProfiles } from "./profile/profile.store.js";
import { MemoryReportStore } from "./reports/report.store.js";
import { createHttpApp } from "./shared/http.js";
import { IdempotencyStore } from "./shared/idempotency.js";
import { seedTrips } from "./trips/trip.store.js";
import { MemoryVisitStore } from "./visits/visit.store.js";
import { fileWeather } from "./weather/weather.file.js";

export interface AppOptions {
  // The clock behind every timestamp and expiry. Tests may pass a fixed one.
  now?: () => Date;
  // The planning agent. By default the real agent with an offline model and
  // the published weather file: no network, key or cost.
  agent?: Agent;
  // Scores two companions' interests. Offline by default.
  matchModel?: ModelClient;
  // Runs one user may start on one local date. Defaults to 10.
  runsPerDay?: number;
  // Users who may read every trace and the dashboard. Defaults to nobody.
  opsViewerIds?: readonly number[];
}

export function createApp(options: AppOptions = {}): FastifyInstance {
  const app = createHttpApp();

  const now = options.now ?? (() => new Date());
  const visits = new MemoryVisitStore();
  const profiles = seedProfiles(visits);
  registerApi(app, {
    authenticate: seededTokens(seedAccountTokens()),
    releases: new FileReleaseStore(),
    places: new FilePlaceCatalog(),
    profiles,
    visits,
    posts: new MemoryPostStore((userId) => profiles.nameOf(userId)),
    companions: new MemoryCompanionStore(async (userId) => {
      const profile = await profiles.find(userId, PUBLISHED_RELEASE);
      const { id, displayName, interests } = profile!;
      return { id, displayName, interests };
    }),
    matchModel: options.matchModel ?? new OfflineMatchModel(),
    groups: seedGroups((userId) => profiles.nameOf(userId)),
    trips: seedTrips(),
    now,
    publicOrigin: "https://travel-planner.example",
    planning: {
      store: new MemoryPlanningStore(now),
      reports: new MemoryReportStore(),
      agent:
        options.agent ??
        createAgent({
          catalog: publishedCatalog(),
          weather: fileWeather(PUBLISHED_DATA),
          model: new OfflineModel(),
        }),
      catalog: publishedCatalog(),
      weather: fileWeather(PUBLISHED_DATA),
      runsPerDay: options.runsPerDay ?? 10,
      opsViewerIds: new Set(options.opsViewerIds),
    },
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
