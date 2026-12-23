// HTTP side of observability: reads the caller and the path.

import type { FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { idFrom } from "../shared/input.js";
import type { ObservabilityService } from "./observability.service.js";

export interface ObservabilityControllerDeps {
  authenticate: Authenticate;
  service: ObservabilityService;
}

type OfRun = FastifyRequest<{ Params: { runId: string } }>;

export class ObservabilityController {
  constructor(private readonly deps: ObservabilityControllerDeps) {}

  trace = async (request: OfRun) => {
    const userId = await this.user(request);
    return this.deps.service.trace(userId, idFrom(request.params.runId));
  };

  logs = async (request: OfRun) => {
    const userId = await this.user(request);
    return this.deps.service.logs(userId, idFrom(request.params.runId));
  };

  // Both public: totals only. The scheduled alert holds no account.
  dashboard = async () => this.deps.service.dashboard();

  slo = async (request: FastifyRequest) => this.deps.service.slo(request.query);

  private user(request: FastifyRequest): Promise<number> {
    return requireUser(request, this.deps.authenticate);
  }
}
