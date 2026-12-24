// HTTP side of planning: reads the caller and the path, hands over to the
// service, and picks the status. See docs/contract/planning.md, section 4.

import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { idFrom, jsonBody } from "../shared/input.js";
import { ProblemError } from "../shared/problem-error.js";
import type { PlanningService } from "./planning.service.js";

export interface PlanningControllerDeps {
  authenticate: Authenticate;
  service: PlanningService;
}

type WithId<Name extends string> = FastifyRequest<{
  Params: Record<Name, string>;
}>;

export class PlanningController {
  constructor(private readonly deps: PlanningControllerDeps) {}

  startRun = async (request: WithId<"tripId">, reply: FastifyReply) => {
    const userId = await this.user(request);
    const body = await this.deps.service.startRun(
      userId,
      idFrom(request.params.tripId),
    );
    reply.code(201);
    return body;
  };

  forecast = async (request: WithId<"tripId">) => {
    const userId = await this.user(request);
    return this.deps.service.forecast(userId, idFrom(request.params.tripId));
  };

  getRun = async (request: WithId<"runId">) => {
    const userId = await this.user(request);
    return this.deps.service.getRun(userId, idFrom(request.params.runId));
  };

  getProposal = async (request: WithId<"proposalId">) => {
    const userId = await this.user(request);
    return this.deps.service.getProposal(
      userId,
      idFrom(request.params.proposalId),
    );
  };

  confirm = async (request: WithId<"proposalId">) => {
    const userId = await this.user(request);
    return this.deps.service.confirm(
      userId,
      idFrom(request.params.proposalId),
      jsonBody(request.body),
    );
  };

  build = async (request: WithId<"proposalId">, reply: FastifyReply) => {
    const userId = await this.user(request);
    const { created, body } = await this.deps.service.build(
      userId,
      idFrom(request.params.proposalId),
    );
    reply.code(created ? 201 : 200);
    return body;
  };

  save = async (request: WithId<"planId">, reply: FastifyReply) => {
    const userId = await this.user(request);
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string" || key.length < 1 || key.length > 255) {
      throw new ProblemError(
        "idempotency-key-missing",
        "Send an Idempotency-Key of 1 to 255 characters",
      );
    }
    const { replayed, plan } = await this.deps.service.save({
      userId,
      planId: idFrom(request.params.planId),
      key,
      readBody: jsonBody(request.body),
    });
    if (replayed) reply.header("Idempotent-Replayed", "true");
    return plan;
  };

  createManual = async (request: WithId<"tripId">, reply: FastifyReply) => {
    const userId = await this.user(request);
    const plan = await this.deps.service.createManual(
      userId,
      idFrom(request.params.tripId),
    );
    reply.code(201);
    return plan;
  };

  planEvents = async (request: WithId<"planId">) => {
    const userId = await this.user(request);
    return this.deps.service.planEvents(userId, idFrom(request.params.planId));
  };

  getPlan = async (request: WithId<"planId">) => {
    const userId = await this.user(request);
    return this.deps.service.getPlan(userId, idFrom(request.params.planId));
  };

  listOwn = async (request: FastifyRequest) => {
    const userId = await this.user(request);
    return this.deps.service.listOwn(userId, request.query);
  };

  listOfGroup = async (request: WithId<"groupId">) => {
    const userId = await this.user(request);
    return this.deps.service.listOfGroup(
      userId,
      idFrom(request.params.groupId),
      request.query,
    );
  };

  private user(request: FastifyRequest): Promise<number> {
    return requireUser(request, this.deps.authenticate);
  }
}
