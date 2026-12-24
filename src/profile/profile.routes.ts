// GET and PATCH /v1/me. Registered by api.ts under the /v1 prefix.

import type { FastifyPluginAsync } from "fastify";
import {
  ProfileController,
  type ProfileControllerDeps,
} from "./profile.controller.js";

export const profileRoutes: FastifyPluginAsync<ProfileControllerDeps> = async (
  app,
  deps,
) => {
  const profile = new ProfileController(deps);

  app.get("/me", profile.get);
  app.get("/me/role", profile.role);
  app.patch("/me", profile.update);
};
