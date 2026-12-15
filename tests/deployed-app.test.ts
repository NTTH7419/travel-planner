// What the public deployment must refuse. Save v1 and its fixed tokens exist
// only in createApp(), for the PA#2 tests.

import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import handler from "../api/index.js";
import { createDeployedApp } from "../src/deployed-app.js";
import { PROBLEM_TYPE_BASE, validBody } from "./helpers.js";

describe("createDeployedApp", () => {
  it("does not expose Save v1, even with a PA#2 test token", async () => {
    const app = createDeployedApp();
    const response = await app.inject({
      method: "POST",
      url: "/v1/plans/1/save",
      headers: {
        authorization: "Bearer user-1",
        "idempotency-key": "deployed-1",
        "content-type": "application/json",
      },
      payload: validBody(),
    });

    expect(response.statusCode).toBe(404);
    expect(response.headers["content-type"]).toContain(
      "application/problem+json",
    );
    expect(response.json().type).toBe(`${PROBLEM_TYPE_BASE}not-found`);
  });

  it.each([
    ["POST", "/v1/trips/1/runs"],
    ["GET", "/v1/runs/1"],
    ["GET", "/v1/proposals/1"],
    ["POST", "/v1/proposals/1/confirm"],
    ["POST", "/v1/proposals/1/build"],
    ["POST", "/v2/plans/1/save"],
    ["GET", "/v2/plans/1"],
    ["GET", "/v2/plans"],
    ["GET", "/v2/groups/1/plans"],
  ] as const)(
    "serves planning: %s %s asks for a sign-in",
    async (method, url) => {
      const response = await createDeployedApp().inject({ method, url });

      expect(response.statusCode).toBe(401);
      expect(response.json().type).toBe(`${PROBLEM_TYPE_BASE}unauthenticated`);
    },
  );

  it.each(["/v1/unknown", "/v2/unknown"])(
    "answers %s with problem details",
    async (url) => {
      const response = await createDeployedApp().inject({ url });

      expect(response.statusCode).toBe(404);
      expect(response.headers["content-type"]).toContain(
        "application/problem+json",
      );
      expect(response.json().type).toBe(`${PROBLEM_TYPE_BASE}not-found`);
    },
  );
});

describe("the Vercel function", () => {
  let server: Server;
  let origin: string;

  beforeEach(async () => {
    server = createServer((request, response) => {
      void handler(request, response);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise((done) => server.close(done));
  });

  it("passes the request to Fastify without starting a server", async () => {
    const response = await fetch(`${origin}/v1/unknown`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ any: "body" }),
    });
    const problem = (await response.json()) as { type: string };

    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain(
      "application/problem+json",
    );
    expect(problem.type).toBe(`${PROBLEM_TYPE_BASE}not-found`);
  });
});
