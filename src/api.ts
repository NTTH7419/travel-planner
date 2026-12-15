// The product's routes over any set of stores. createApp() passes in-memory
// ones and createDeployedApp() passes PostgreSQL.

import type { FastifyInstance } from "fastify";
import type { Authenticate } from "./auth/authenticate.js";
import { groupRoutes } from "./groups/group.routes.js";
import { GroupService } from "./groups/group.service.js";
import type { GroupStore } from "./groups/group.store.js";
import type { PlaceCatalogStore } from "./places/place-catalog.store.js";
import { placeRoutes } from "./places/place.routes.js";
import { PlaceService } from "./places/place.service.js";
import type { ReleaseStore } from "./places/release.store.js";
import { profileRoutes } from "./profile/profile.routes.js";
import { ProfileService } from "./profile/profile.service.js";
import type { ProfileStore } from "./profile/profile.store.js";
import { tripRoutes } from "./trips/trip.routes.js";
import { TripService } from "./trips/trip.service.js";
import type { TripStore } from "./trips/trip.store.js";

export interface ApiDeps {
  authenticate: Authenticate;
  releases: ReleaseStore;
  places: PlaceCatalogStore;
  profiles: ProfileStore;
  groups: GroupStore;
  trips: TripStore;
  now: () => Date;
  publicOrigin: string;
}

export function registerApi(app: FastifyInstance, deps: ApiDeps): void {
  const { authenticate } = deps;
  const prefix = "/v1";
  app.register(profileRoutes, {
    prefix,
    authenticate,
    service: new ProfileService(deps.profiles, deps.releases),
  });
  app.register(groupRoutes, {
    prefix,
    authenticate,
    service: new GroupService(deps),
  });
  app.register(placeRoutes, {
    prefix,
    authenticate,
    service: new PlaceService(deps.places),
  });
  app.register(tripRoutes, {
    prefix,
    authenticate,
    service: new TripService(deps),
  });
}
