import type { FastifyReply, FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { idFrom, jsonBody } from "../shared/input.js";
import type { TripService } from "./trip.service.js";

export interface TripControllerDeps {
  authenticate: Authenticate;
  service: TripService;
}

type OnTrip = FastifyRequest<{ Params: { tripId: string } }>;
type InGroup = FastifyRequest<{ Params: { groupId: string } }>;

export class TripController {
  constructor(private readonly deps: TripControllerDeps) {}

  create = async (request: FastifyRequest, reply: FastifyReply) => {
    const userId = await this.user(request);
    const trip = await this.deps.service.create(userId, jsonBody(request.body));
    reply.code(201).header("Location", `/v1/trips/${trip.id}`);
    return trip;
  };

  listPersonal = async (request: FastifyRequest) => {
    const userId = await this.user(request);
    return this.deps.service.listPersonal(userId, request.query);
  };

  listOfGroup = async (request: InGroup) => {
    const userId = await this.user(request);
    return this.deps.service.listOfGroup(
      userId,
      idFrom(request.params.groupId),
      request.query,
    );
  };

  get = async (request: OnTrip) => {
    const userId = await this.user(request);
    return this.deps.service.get(userId, idFrom(request.params.tripId));
  };

  update = async (request: OnTrip) => {
    const userId = await this.user(request);
    return this.deps.service.update(
      userId,
      idFrom(request.params.tripId),
      jsonBody(request.body),
    );
  };

  private user(request: FastifyRequest): Promise<number> {
    return requireUser(request, this.deps.authenticate);
  }
}
