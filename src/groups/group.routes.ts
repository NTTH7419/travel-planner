// The group routes. Registered by api.ts under the /v1 prefix.

import type { FastifyPluginAsync } from "fastify";
import {
  GroupController,
  type GroupControllerDeps,
} from "./group.controller.js";

export const groupRoutes: FastifyPluginAsync<GroupControllerDeps> = async (
  app,
  deps,
) => {
  const groups = new GroupController(deps);

  app.post("/groups", groups.create);
  app.get("/groups", groups.list);
  app.post("/groups/join", groups.join);
  app.get("/groups/:groupId", groups.get);
  app.patch("/groups/:groupId", groups.update);
  app.patch("/groups/:groupId/members/:userId/cap", groups.setCap);
  app.post("/groups/:groupId/invites", groups.invite);
  app.delete("/groups/:groupId/invites/:inviteId", groups.revokeInvite);
};
