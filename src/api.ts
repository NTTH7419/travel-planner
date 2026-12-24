// The product's routes over any set of stores. createApp() passes in-memory
// ones and createDeployedApp() passes PostgreSQL.

import type { FastifyInstance } from "fastify";
import type { Agent } from "./agent/agent.js";
import type { ModelClient } from "./agent/model.js";
import type { Authenticate } from "./auth/authenticate.js";
import { companionRoutes } from "./companions/companion.routes.js";
import { CompanionService } from "./companions/companion.service.js";
import type { CompanionStore } from "./companions/companion.store.js";
import { MatchScorer } from "./companions/match-scorer.js";
import { observabilityRoutes } from "./observability/observability.routes.js";
import { ObservabilityService } from "./observability/observability.service.js";
import { groupRoutes } from "./groups/group.routes.js";
import { GroupService } from "./groups/group.service.js";
import type { GroupStore } from "./groups/group.store.js";
import type { CatalogStore } from "./places/catalog.store.js";
import type { PlaceCatalogStore } from "./places/place-catalog.store.js";
import { placeRoutes } from "./places/place.routes.js";
import { PlaceService } from "./places/place.service.js";
import type { ReleaseStore } from "./places/release.store.js";
import { planningRoutes } from "./plans/planning.routes.js";
import { PlanningService } from "./plans/planning.service.js";
import type { PlanningStore } from "./plans/planning.store.js";
import { postRoutes } from "./posts/post.routes.js";
import { PostService } from "./posts/post.service.js";
import type { PostStore } from "./posts/post.store.js";
import { profileRoutes } from "./profile/profile.routes.js";
import { ProfileService } from "./profile/profile.service.js";
import type { ProfileStore } from "./profile/profile.store.js";
import { reportRoutes } from "./reports/report.routes.js";
import { ReportService } from "./reports/report.service.js";
import type { ReportStore } from "./reports/report.store.js";
import type { WeatherSource } from "./weather/weather.model.js";
import { tripRoutes } from "./trips/trip.routes.js";
import { TripService } from "./trips/trip.service.js";
import type { TripStore } from "./trips/trip.store.js";
import { visitRoutes } from "./visits/visit.routes.js";
import { VisitService } from "./visits/visit.service.js";
import type { VisitStore } from "./visits/visit.store.js";

export interface ApiDeps {
  authenticate: Authenticate;
  releases: ReleaseStore;
  places: PlaceCatalogStore;
  profiles: ProfileStore;
  posts: PostStore;
  companions: CompanionStore;
  matchModel: ModelClient; // scores two people's interests
  groups: GroupStore;
  trips: TripStore;
  visits: VisitStore;
  now: () => Date;
  publicOrigin: string;
  // Runs, proposals and PA#3 plans. Left out, the routes are not registered.
  planning?: PlanningDeps;
}

export interface PlanningDeps {
  store: PlanningStore;
  agent: Agent;
  catalog: CatalogStore; // the trip's pinned release, for line prices
  weather: WeatherSource; // Save loads a fresh forecast every time
  runsPerDay: number;
  opsViewerIds: ReadonlySet<number>; // may read every trace
  reports: ReportStore;
}

export function registerApi(app: FastifyInstance, deps: ApiDeps): void {
  const { authenticate } = deps;
  const prefix = "/v1";
  app.register(profileRoutes, {
    prefix,
    authenticate,
    service: new ProfileService(deps.profiles, deps.releases),
  });
  app.register(postRoutes, {
    prefix,
    authenticate,
    service: new PostService(deps.posts, deps.profiles, deps.now),
  });
  const matchScorer = new MatchScorer(deps.matchModel, deps.now);
  app.register(companionRoutes, {
    prefix,
    authenticate,
    service: new CompanionService(
      deps.companions,
      deps.profiles,
      matchScorer,
      deps.now,
    ),
  });
  app.register(groupRoutes, {
    prefix,
    authenticate,
    service: new GroupService(deps),
  });
  const placeService = new PlaceService(deps.places);
  app.register(placeRoutes, {
    prefix,
    authenticate,
    service: placeService,
  });
  app.register(visitRoutes, {
    prefix,
    authenticate,
    service: new VisitService(deps.visits, placeService, deps.now),
  });
  const tripService = new TripService(deps);
  app.register(tripRoutes, { prefix, authenticate, service: tripService });

  if (deps.planning) {
    const { store, agent, catalog, weather, runsPerDay, opsViewerIds } =
      deps.planning;
    const planningService = new PlanningService({
      planning: store,
      agent,
      catalog,
      tripService,
      trips: deps.trips,
      groups: deps.groups,
      weather,
      runsPerDay,
      opsViewerIds,
    });
    app.register(planningRoutes, { authenticate, service: planningService });
    app.register(reportRoutes, {
      authenticate,
      service: new ReportService({
        reports: deps.planning.reports,
        plans: planningService,
        groups: deps.groups,
        now: deps.now,
      }),
    });
    app.register(observabilityRoutes, {
      prefix,
      authenticate,
      service: new ObservabilityService({
        planning: store,
        planningService,
        companions: deps.companions,
        opsViewerIds,
        now: deps.now,
      }),
    });
  }
}
