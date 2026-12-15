import type { FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import type { PlaceService } from "./place.service.js";

export interface PlaceControllerDeps {
  authenticate: Authenticate;
  service: PlaceService;
}

// Any signed-in user reads the same catalog; the caller only has to exist.
export class PlaceController {
  constructor(private readonly deps: PlaceControllerDeps) {}

  search = async (request: FastifyRequest) => {
    await requireUser(request, this.deps.authenticate);
    return this.deps.service.search(request.query);
  };

  filters = async (request: FastifyRequest) => {
    await requireUser(request, this.deps.authenticate);
    return this.deps.service.filters(request.query);
  };

  detail = async (request: FastifyRequest<{ Params: { placeId: string } }>) => {
    await requireUser(request, this.deps.authenticate);
    return this.deps.service.detail(request.params.placeId, request.query);
  };
}
