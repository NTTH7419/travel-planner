import type { FastifyRequest } from "fastify";
import { requireUser, type Authenticate } from "../auth/authenticate.js";
import { jsonBody } from "../shared/input.js";
import type { ProfileService } from "./profile.service.js";

export interface ProfileControllerDeps {
  authenticate: Authenticate;
  service: ProfileService;
}

export class ProfileController {
  constructor(private readonly deps: ProfileControllerDeps) {}

  role = async (request: FastifyRequest) => {
    return this.deps.service.role(
      await requireUser(request, this.deps.authenticate),
    );
  };

  get = async (request: FastifyRequest) => {
    const userId = await requireUser(request, this.deps.authenticate);
    return this.deps.service.get(userId);
  };

  update = async (request: FastifyRequest) => {
    const userId = await requireUser(request, this.deps.authenticate);
    return this.deps.service.update(userId, jsonBody(request.body));
  };
}
