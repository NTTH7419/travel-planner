import type { FastifyPluginAsync } from "fastify";
import {
  ReportController,
  type ReportControllerDeps,
} from "./report.controller.js";

export const reportRoutes: FastifyPluginAsync<ReportControllerDeps> = async (
  app,
  deps,
) => {
  const reports = new ReportController(deps);

  app.post("/v2/plans/:planId/reports", reports.create);
  app.get("/v2/plans/:planId/reports", reports.ofPlan);
  app.get("/v2/groups/:groupId/reports", reports.ofGroup);
};
