// The product's routes over any set of stores. createApp() passes in-memory
// ones and createDeployedApp() passes PostgreSQL.

import type { FastifyInstance } from "fastify";
import type { Authenticate } from "./auth/authenticate.js";
import type { ReleaseStore } from "./places/release.store.js";
import { profileRoutes } from "./profile/profile.routes.js";
import { ProfileService } from "./profile/profile.service.js";
import type { ProfileStore } from "./profile/profile.store.js";

export interface ApiDeps {
  authenticate: Authenticate;
  releases: ReleaseStore;
  profiles: ProfileStore;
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
}
