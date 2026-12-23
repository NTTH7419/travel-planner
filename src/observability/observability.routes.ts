// The observability routes. Registered by api.ts under the /v1 prefix.

import type { FastifyPluginAsync } from "fastify";
import {
  ObservabilityController,
  type ObservabilityControllerDeps,
} from "./observability.controller.js";

export const observabilityRoutes: FastifyPluginAsync<
  ObservabilityControllerDeps
> = async (app, deps) => {
  const observability = new ObservabilityController(deps);

  app.get("/runs/:runId/trace", observability.trace);
  app.get("/runs/:runId/logs", observability.logs);
  app.get("/ops/dashboard", observability.dashboard);
  app.get("/slo", observability.slo);
};
