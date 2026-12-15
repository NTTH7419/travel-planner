import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { idFrom, jsonBody } from "../shared/input.js";
import type { GroupService } from "./group.service.js";

export interface GroupControllerDeps {
  authenticate: Authenticate;
  service: GroupService;
}

type InGroup<Extra = unknown> = FastifyRequest<{
  Params: { groupId: string } & Extra;
}>;

export class GroupController {
  constructor(private readonly deps: GroupControllerDeps) {}

  create = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await this.user(request);
    const group = await this.deps.service.create(
      userId,
      jsonBody(request.body),
    );
    reply.code(201).header("Location", `/v1/groups/${group.id}`);
    return group;
  };

  list = async (request: FastifyRequest) => {
    const userId = await this.user(request);
    return this.deps.service.list(userId, request.query);
  };

  get = async (request: InGroup) => {
    const userId = await this.user(request);
    return this.deps.service.get(userId, idFrom(request.params.groupId));
  };

  update = async (request: InGroup) => {
    const userId = await this.user(request);
    return this.deps.service.update(
      userId,
      idFrom(request.params.groupId),
      jsonBody(request.body),
    );
  };

  setCap = async (request: InGroup<{ userId: string }>) => {
    const callerId = await this.user(request);
    return this.deps.service.setCap(
      callerId,
      idFrom(request.params.groupId),
      idFrom(request.params.userId),
      jsonBody(request.body),
    );
  };

  invite = async (request: InGroup, reply: FastifyReply) => {
    const userId = await this.user(request);
    const invite = await this.deps.service.invite(
      userId,
      idFrom(request.params.groupId),
      jsonBody(request.body),
    );
    reply.code(201).header("Cache-Control", "no-store");
    return invite;
  };

  revokeInvite = async (
    request: InGroup<{ inviteId: string }>,
    reply: FastifyReply,
  ) => {
    const userId = await this.user(request);
    await this.deps.service.revokeInvite(
      userId,
      idFrom(request.params.groupId),
      idFrom(request.params.inviteId),
    );
    return reply.code(204).send();
  };

  join = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await this.user(request);
    const { group, isNew } = await this.deps.service.join(
      userId,
      jsonBody(request.body),
    );
    if (isNew) reply.code(201).header("Location", `/v1/groups/${group.id}`);
    return group;
  };

  private user(request: FastifyRequest): Promise<number> {
    return requireUser(request, this.deps.authenticate);
  }
}
