import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { idFrom, jsonBody } from "../shared/input.js";
import type { CompanionService } from "./companion.service.js";

export interface CompanionControllerDeps {
  authenticate: Authenticate;
  service: CompanionService;
}

type PersonRequest = FastifyRequest<{ Params: { userId: string } }>;

export class CompanionController {
  constructor(private readonly deps: CompanionControllerDeps) {}

  list = async (request: FastifyRequest) => {
    const caller = await this.caller(request);
    return this.deps.service.list(caller, request.query);
  };

  optIn = async (request: FastifyRequest, reply: FastifyReply) => {
    const caller = await this.caller(request);
    await this.deps.service.optIn(caller);
    return reply.code(204).send();
  };

  optOut = async (request: FastifyRequest, reply: FastifyReply) => {
    const caller = await this.caller(request);
    await this.deps.service.optOut(caller);
    return reply.code(204).send();
  };

  match = async (request: PersonRequest) => {
    const caller = await this.caller(request);
    return this.deps.service.match(caller, idFrom(request.params.userId));
  };

  block = async (request: PersonRequest, reply: FastifyReply) => {
    const caller = await this.caller(request);
    await this.deps.service.block(caller, idFrom(request.params.userId));
    return reply.code(204).send();
  };

  unblock = async (request: PersonRequest, reply: FastifyReply) => {
    const caller = await this.caller(request);
    await this.deps.service.unblock(caller, idFrom(request.params.userId));
    return reply.code(204).send();
  };

  blocked = async (request: FastifyRequest) => {
    const caller = await this.caller(request);
    return this.deps.service.blocked(caller);
  };

  report = async (request: PersonRequest, reply: FastifyReply) => {
    const caller = await this.caller(request);
    const personId = idFrom(request.params.userId);
    const readBody = jsonBody(request.body);
    const report = await this.deps.service.report(caller, personId, readBody);
    return reply.code(201).send(report);
  };

  reports = async (request: FastifyRequest) => {
    const caller = await this.caller(request);
    return this.deps.service.reports(caller, request.query);
  };

  private caller(request: FastifyRequest) {
    return requireUser(request, this.deps.authenticate);
  }
}
