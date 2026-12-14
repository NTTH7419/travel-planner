// Builds the app the public deployment runs. It never registers Save v1 or the
// fixed PA#2 tokens: Save v1 checks only that places and items exist, and
// anyone can read those tokens in this repository.

import type { FastifyInstance } from "fastify";
import { createHttpApp, type HttpOptions } from "./shared/http.js";

export function createDeployedApp(options: HttpOptions = {}): FastifyInstance {
  return createHttpApp(options);
}
