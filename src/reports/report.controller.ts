// HTTP side of problem reports.

import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { idFrom, jsonBody } from "../shared/input.js";
import type { ReportService } from "./report.service.js";

export interface ReportControllerDeps {
  authenticate: Authenticate;
  service: ReportService;
}

type WithId<Name extends string> = FastifyRequest<{
  Params: Record<Name, string>;
}>;

export class ReportController {
  constructor(private readonly deps: ReportControllerDeps) {}

  create = async (request: WithId<"planId">, reply: FastifyReply) => {
    const userId = await this.user(request);
    const report = await this.deps.service.create(
      userId,
      idFrom(request.params.planId),
      jsonBody(request.body),
    );
    reply.code(201);
    return report;
  };

  ofPlan = async (request: WithId<"planId">) => {
    const userId = await this.user(request);
    const planId = idFrom(request.params.planId);
    return this.deps.service.ofPlan(userId, planId, request.query);
  };

  ofGroup = async (request: WithId<"groupId">) => {
    const userId = await this.user(request);
    const groupId = idFrom(request.params.groupId);
    return this.deps.service.ofGroup(userId, groupId, request.query);
  };

  private user(request: FastifyRequest): Promise<number> {
    return requireUser(request, this.deps.authenticate);
  }
}
