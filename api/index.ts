// The Vercel function. vercel.json sends every /v1 and /v2 request here, and
// Fastify answers it. Nothing listens on a port.

import type { IncomingMessage, ServerResponse } from "node:http";
import { createDeployedApp } from "../src/deployed-app.js";

// VERCEL is set on the platform, so tests stay quiet.
const app = createDeployedApp({ logger: process.env.VERCEL === "1" });

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  await app.ready();
  app.server.emit("request", request, response);
}
