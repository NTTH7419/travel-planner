// The planning routes. api.ts registers them without a prefix, because they
// span /v1 (runs and proposals) and /v2 (PA#3 plans).

import type { FastifyPluginAsync } from "fastify";
import {
  PlanningController,
  type PlanningControllerDeps,
} from "./planning.controller.js";

export const planningRoutes: FastifyPluginAsync<
  PlanningControllerDeps
> = async (app, deps) => {
  const planning = new PlanningController(deps);

  app.post("/v1/trips/:tripId/runs", planning.startRun);
  app.get("/v1/trips/:tripId/forecast", planning.forecast);
  app.get("/v1/runs/:runId", planning.getRun);
  app.get("/v1/proposals/:proposalId", planning.getProposal);
  app.post("/v1/proposals/:proposalId/confirm", planning.confirm);
  app.post("/v1/proposals/:proposalId/build", planning.build);
  app.post("/v2/plans/:planId/save", planning.save);
  app.post("/v2/trips/:tripId/plans", planning.createManual);
  app.get("/v2/plans/:planId", planning.getPlan);
  app.get("/v2/plans/:planId/events", planning.planEvents);
  app.get("/v2/plans", planning.listOwn);
  app.get("/v2/groups/:groupId/plans", planning.listOfGroup);
};
