// The trace, the log lines, the dashboard, the SLO and the forecast, from
// docs/contract/observability.md. A whole web run goes through createApp()
// and app.inject with the real agent and a fake model: no network, database
// or real model.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import { createAgent } from "../src/agent/agent.js";
import type { ModelRequest } from "../src/agent/model.js";
import { createApp } from "../src/app.js";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { fileWeather } from "../src/weather/weather.file.js";
import { publishedData } from "./eval-runner.js";
import { cooperative, FakeModel, type FakeAnswer } from "./fake-model.js";
import { PROBLEM_TYPE_BASE } from "./helpers.js";

const OWNER = "user-1";
const MEMBER = "user-2";
const OUTSIDER = "user-3"; // also the ops viewer where a test names one
const OUTSIDER_ID = 3;
const DAY = {
  date: "2026-12-15",
  startTime: "09:00",
  endTime: "20:00",
  startPlaceId: "p017",
};
const EMAIL = "owner.secret@example.com";
const KEY = "AIzaSyFakeFakeFakeFakeFake123";
const EMAIL_SHAPE = /[\w.+-]+@[\w-]+\.[\w.]+/;

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let now: Date;
let app: FastifyInstance;

function call(
  token: string | null,
  method: "GET" | "POST" | "PATCH",
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: {
      ...headers,
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
}

async function ok(
  response: Promise<LightMyRequestResponse>,
  status = 200,
): Promise<Json> {
  const answered = await response;
  expect(answered.statusCode, answered.body).toBe(status);
  return answered.json<Json>();
}

async function expectProblem(
  response: Promise<LightMyRequestResponse>,
  status: number,
  slug: string,
) {
  const answered = await response;
  expect(answered.statusCode).toBe(status);
  expect(answered.headers["content-type"]).toContain(
    "application/problem+json",
  );
  expect(answered.json<Json>().type).toBe(PROBLEM_TYPE_BASE + slug);
  return answered.body;
}

async function start(
  answers: readonly FakeAnswer[] = Array(10).fill(cooperative),
  opsViewerIds: readonly number[] = [],
) {
  now = new Date("2026-12-14T03:00:00.000Z");
  const agent = createAgent({
    catalog: new CatalogStore(loadCatalogFiles(publishedData)),
    weather: fileWeather(publishedData),
    model: new FakeModel(answers),
  });
  app = createApp({ agent, now: () => now, opsViewerIds });
  await ok(call(OWNER, "PATCH", "/v1/trips/100", { days: [DAY] }));
}

async function draftRun() {
  const { run, proposal } = await ok(
    call(OWNER, "POST", "/v1/trips/100/runs"),
    201,
  );
  const choices = (proposal.places as Json[]).map(({ placeId }) => ({
    placeId: placeId as string,
    selection: "keep",
  }));
  const url = `/v1/proposals/${proposal.id}`;
  await ok(call(OWNER, "POST", `${url}/confirm`, { choices }));
  const { plan } = await ok(call(OWNER, "POST", `${url}/build`), 201);
  return { runId: run.id as number, plan };
}

let saves = 0;
function save(plan: Json, stops: Json[]) {
  const body = {
    stops: stops.map((stop) => ({
      ...stop,
      items: (stop.items as Json[]).map(({ itemId, qty, forUserIds }) => ({
        itemId,
        qty,
        forUserIds,
      })),
    })),
  };
  saves += 1;
  const key = { "idempotency-key": `observed-${saves}` };
  return call(OWNER, "POST", `/v2/plans/${plan.id}/save`, body, key);
}

beforeEach(() => start());

describe("GET /v1/runs/{runId}/trace", () => {
  it("shows each tool and model call as its own step, then Save's validator", async () => {
    const { runId, plan } = await draftRun();
    await ok(save(plan, plan.stops));

    const trace = await ok(call(OWNER, "GET", `/v1/runs/${runId}/trace`));

    expect(trace).toMatchObject({
      runId,
      tripId: 100,
      planId: plan.id,
      status: "finished",
    });
    const kinds = (kind: string) =>
      (trace.steps as Json[]).filter((step) => step.kind === kind);
    expect(kinds("tool").map(({ name }) => name)).toEqual([
      "get_profile",
      "get_profile",
      "search_places",
      "validate_plan",
      "compute_cost",
    ]);
    expect(kinds("tool")).toHaveLength(trace.toolCalls);
    for (const step of [...kinds("tool"), ...kinds("model")]) {
      expect(step.ok).toBe(true);
      expect(step.durationMs).toBeTypeOf("number");
    }
    expect(kinds("model")).toHaveLength(2);
    expect(trace.steps.at(-2)).toMatchObject({ kind: "validator", ok: true });
    expect(trace.steps.at(-1).name).toBe("plan-saved");
  });

  it("shows a refused Save with the rules it broke", async () => {
    const { runId, plan } = await draftRun();
    const twice = [plan.stops[0], plan.stops[0]];
    await expectProblem(save(plan, twice), 422, "plan-rejected");

    const { steps } = await ok(call(OWNER, "GET", `/v1/runs/${runId}/trace`));

    expect(steps.at(-1)).toMatchObject({ kind: "validator", ok: false });
    expect(steps.at(-1).detail).toContain("Refused: ");
  });

  it("shows a failed model call, then the attempt that worked", async () => {
    const overloaded = new Error("the model provider answered 503: busy");
    await start([overloaded, ...Array<FakeAnswer>(5).fill(cooperative)]);
    const { runId } = await draftRun();

    const { steps } = await ok(call(OWNER, "GET", `/v1/runs/${runId}/trace`));

    const models = (steps as Json[]).filter(({ kind }) => kind === "model");
    expect(models.map((step) => step.ok)).toEqual([false, true, true]);
    expect(models[0]!.detail).toContain("503");
  });

  it("is hidden from the group until Save, then open to it", async () => {
    const { runId, plan } = await draftRun();
    const url = `/v1/runs/${runId}/trace`;
    const hidden = await expectProblem(
      call(MEMBER, "GET", url),
      404,
      "not-found",
    );
    const missing = await expectProblem(
      call(MEMBER, "GET", "/v1/runs/999/trace"),
      404,
      "not-found",
    );
    expect(hidden).toBe(missing);

    await ok(save(plan, plan.stops));

    await ok(call(MEMBER, "GET", url));
    await expectProblem(call(OUTSIDER, "GET", url), 404, "not-found");
    await expectProblem(call(null, "GET", url), 401, "unauthenticated");
  });

  it("is open to an ops viewer", async () => {
    await start(undefined, [OUTSIDER_ID]);
    const { runId, plan } = await draftRun();

    const trace = await ok(call(OUTSIDER, "GET", `/v1/runs/${runId}/trace`));
    await ok(call(OUTSIDER, "GET", `/v1/runs/${runId}/logs`));

    // The draft itself stays private: the stops are counted, not shown.
    const text = JSON.stringify(trace);
    for (const { placeId } of plan.stops as Json[]) {
      expect(text).not.toContain(placeId);
    }
    const checked = (trace.steps as Json[]).find(
      ({ name }) => name === "validate_plan",
    );
    expect(checked!.detail).toBe(`{"stops":${plan.stops.length}}`);
  });
});

describe("GET /v1/runs/{runId}/logs", () => {
  it("gives every line of the run by its one id, in order", async () => {
    const { runId, plan } = await draftRun();
    await ok(save(plan, plan.stops));

    const { items } = await ok(call(OWNER, "GET", `/v1/runs/${runId}/logs`));

    for (const line of items as Json[]) {
      expect(line).toMatchObject({ runId, planId: plan.id });
      expect(["info", "warn", "error"]).toContain(line.level);
      expect(["api", "agent", "validator"]).toContain(line.service);
      expect(Date.parse(line.time)).not.toBeNaN();
    }
    const types = (items as Json[]).map(({ type }) => type as string);
    expect(types.filter((type) => !/^(tool|model)-call$/.test(type))).toEqual([
      "run-started",
      "proposal-ready",
      "proposal-confirmed",
      "build-started",
      "draft-ready",
      "save-validated",
      "plan-saved",
    ]);
  });

  it("logs an interrupted run as an error", async () => {
    await start([], [OUTSIDER_ID]);
    const url = "/v1/trips/100/runs";
    await expectProblem(call(OWNER, "POST", url), 503, "model-unavailable");

    const { items } = await ok(call(OWNER, "GET", "/v1/runs/1/logs"));

    expect(items.at(-1)).toMatchObject({
      type: "run-interrupted",
      level: "error",
    });
  });

  it("shows a run whose request lost its lease as interrupted, without a false line", async () => {
    const stalled = (request: ModelRequest) => {
      now = new Date(now.getTime() + 121_000);
      return cooperative(request);
    };
    await start([stalled]);
    const url = "/v1/trips/100/runs";
    await expectProblem(call(OWNER, "POST", url), 409, "run-interrupted");

    const trace = await ok(call(OWNER, "GET", "/v1/runs/1/trace"));
    const { items } = await ok(call(OWNER, "GET", "/v1/runs/1/logs"));

    expect(trace.status).toBe("interrupted");
    expect(trace.warning.code).toBe("interrupted");
    const types = (items as Json[]).map(({ type }) => type as string);
    expect(types).not.toContain("run-interrupted");
  });

  it("counts a Save today of a run started more than a week ago", async () => {
    await start(undefined, [OUTSIDER_ID]);
    const { plan } = await draftRun();
    now = new Date(now.getTime() + 8 * 86_400_000);
    await save(plan, [plan.stops[0], plan.stops[0]]);

    const dashboard = await ok(call(null, "GET", "/v1/ops/dashboard"));

    expect(dashboard.runs.started).toBe(0);
    expect(dashboard.validator).toMatchObject({ saves: 1, refusedSaves: 1 });
  });

  it("holds no name, email, interest, prompt or key, whatever people wrote", async () => {
    const leaky = new Error(`refused key ${KEY} of ${EMAIL}`);
    await start(
      [leaky, ...Array<FakeAnswer>(5).fill(cooperative)],
      [OUTSIDER_ID],
    );
    await ok(
      call(OWNER, "PATCH", "/v1/me", {
        displayName: `Owner Secretname ${EMAIL}`,
        interests: ["lacquer painting", `write to ${EMAIL}`],
      }),
    );
    const { runId, plan } = await draftRun();
    await ok(save(plan, plan.stops));

    const answers = await Promise.all([
      call(OUTSIDER, "GET", `/v1/runs/${runId}/logs`),
      call(OUTSIDER, "GET", `/v1/runs/${runId}/trace`),
      call(null, "GET", "/v1/ops/dashboard"),
      call(null, "GET", "/v1/slo"),
    ]);

    for (const { statusCode, body } of answers) {
      expect(statusCode).toBe(200);
      expect(body).not.toContain("Secretname");
      expect(body).not.toContain("lacquer");
      expect(body).not.toContain(KEY);
      expect(body).not.toMatch(EMAIL_SHAPE);
    }
    expect(answers[0]!.body).toContain("[removed]");
  });
});

describe("GET /v1/ops/dashboard", () => {
  it("counts what happened", async () => {
    await start(undefined, [OUTSIDER_ID]);
    const { runId, plan } = await draftRun();
    const twice = [plan.stops[0], plan.stops[0]];
    await expectProblem(save(plan, twice), 422, "plan-rejected");
    await ok(save(plan, plan.stops));

    const dashboard = await ok(call(null, "GET", "/v1/ops/dashboard"));

    expect(dashboard).toMatchObject({
      runs: { started: 1, finished: 1, interrupted: 0, waitingForUser: 0 },
      plansPerHour: [{ hour: "2026-12-14T03:00:00Z", plans: 1 }],
      toolCalls: { total: 5, judged: 5, correct: 5, share: 1 },
      validator: { saves: 2, refusedSaves: 1 },
      model: { calls: 2, errors: 0, timeouts: 0, billedVnd: 0, capVnd: 0 },
      slo: { status: "no-data", ended: 1, good: 1 },
    });
    expect(Object.keys(dashboard.validator.byCode).length).toBeGreaterThan(0);
    expect(dashboard.recentRuns).toMatchObject([
      { runId, status: "finished", toolCalls: 5 },
    ]);
  });
});

describe("GET /v1/slo", () => {
  it("answers without an account, with totals only", async () => {
    const slo = await ok(call(null, "GET", "/v1/slo"));

    expect(slo).toEqual({
      target: 0.9,
      withinSeconds: 60,
      windowDays: 7,
      ended: 0,
      good: 0,
      ratio: null,
      status: "no-data",
      lastMissAt: null,
      checkedAt: now.toISOString(),
    });
  });

  it("reads the runs again only after 15 seconds", async () => {
    const ended = async () => (await ok(call(null, "GET", "/v1/slo"))).ended;
    expect(await ended()).toBe(0);
    await draftRun();
    expect(await ended()).toBe(0);
    now = new Date(now.getTime() + 15_000);
    expect(await ended()).toBe(1);
  });

  it("takes a tighter limit for a rehearsal, and refuses a looser one", async () => {
    const slo = await ok(call(null, "GET", "/v1/slo?withinSeconds=1"));
    expect(slo.withinSeconds).toBe(1);
    for (const value of ["0", "61", "x", "1.5"]) {
      const url = `/v1/slo?withinSeconds=${value}`;
      await expectProblem(call(null, "GET", url), 400, "validation");
    }
  });
});

describe("GET /v1/trips/{tripId}/forecast", () => {
  it("names the hours when an outdoor stop would be refused", async () => {
    const forecast = await ok(call(MEMBER, "GET", "/v1/trips/100/forecast"));

    expect(forecast).toEqual({
      days: [
        { date: DAY.date, holiday: null, inForecast: true, rainyHours: [] },
      ],
    });
    await expectProblem(
      call(OUTSIDER, "GET", "/v1/trips/100/forecast"),
      404,
      "not-found",
    );
  });
});
