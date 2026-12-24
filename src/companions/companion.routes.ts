import type { FastifyPluginAsync } from "fastify";
import {
  CompanionController,
  type CompanionControllerDeps,
} from "./companion.controller.js";

export const companionRoutes: FastifyPluginAsync<
  CompanionControllerDeps
> = async (app, deps) => {
  const companions = new CompanionController(deps);
  app.addHook("onRequest", async (_request, reply) => {
    reply.header("Cache-Control", "private, no-store");
  });
  app.get("/companions", companions.list);
  app.put("/companions/me", companions.optIn);
  app.delete("/companions/me", companions.optOut);
  app.get("/companions/blocks", companions.blocked);
  app.get("/companions/reports", companions.reports);
  app.put("/companions/:userId/match", companions.match);
  app.put("/companions/:userId/block", companions.block);
  app.delete("/companions/:userId/block", companions.unblock);
  app.post("/companions/:userId/reports", companions.report);
};
