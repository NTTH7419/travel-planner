// The Fastify setup every app shares: raw bodies, and problem details for each
// error. It registers no routes.

import Fastify, { type FastifyInstance } from "fastify";
import { sendProblem } from "./problems.js";

export interface HttpOptions {
  // Logs requests and unexpected errors. Off by default, so tests stay quiet.
  logger?: boolean;
}

export function createHttpApp(options: HttpOptions = {}): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false });

  // Keep every body as raw text. Contracts check the caller and headers
  // before the JSON, so handlers parse it themselves.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => {
    done(null, body);
  });

  app.setNotFoundHandler((request, reply) => {
    sendProblem(reply, "not-found", `No such path: ${request.url}`);
  });

  app.setErrorHandler((error, request, reply) => {
    if ((error as { statusCode?: number }).statusCode === 413) {
      sendProblem(reply, "validation", "The request body is too large", [
        { pointer: "", detail: "must be at most 1 MiB" },
      ]);
      return;
    }
    request.log.error(error);
    sendProblem(reply, "internal", "Something went wrong on our side");
  });

  return app;
}
