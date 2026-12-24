import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { jsonBody } from "../shared/input.js";
import type { VisitService } from "./visit.service.js";

export interface VisitControllerDeps {
  authenticate: Authenticate;
  service: VisitService;
}

type PlaceRequest = FastifyRequest<{ Params: { placeId: string } }>;

export class VisitController {
  constructor(private readonly deps: VisitControllerDeps) {}

  list = async (request: FastifyRequest) => {
    const userId = await requireUser(request, this.deps.authenticate);
    return this.deps.service.list(userId, request.query);
  };

  activity = async (request: PlaceRequest) => {
    const userId = await requireUser(request, this.deps.authenticate);
    return this.deps.service.activity(
      userId,
      request.params.placeId,
      request.query,
    );
  };

  addBookmark = (request: PlaceRequest, reply: FastifyReply) =>
    this.bookmark(request, reply, true);

  removeBookmark = (request: PlaceRequest, reply: FastifyReply) =>
    this.bookmark(request, reply, false);

  checkIn = async (request: PlaceRequest) => {
    const userId = await requireUser(request, this.deps.authenticate);
    return this.deps.service.checkIn(
      userId,
      request.params.placeId,
      request.query,
    );
  };

  review = async (request: PlaceRequest) => {
    const userId = await requireUser(request, this.deps.authenticate);
    return this.deps.service.review(
      userId,
      request.params.placeId,
      request.query,
      jsonBody(request.body),
    );
  };

  private async bookmark(
    request: PlaceRequest,
    reply: FastifyReply,
    saved: boolean,
  ) {
    const userId = await requireUser(request, this.deps.authenticate);
    await this.deps.service.bookmark(
      userId,
      request.params.placeId,
      request.query,
      saved,
    );
    return reply.code(204).send();
  }
}
