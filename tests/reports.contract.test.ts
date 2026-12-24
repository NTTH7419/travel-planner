// Reports of a problem with a stop, from docs/contract/schedules.md section 4.
// Through createApp() and app.inject only, with no network, database or real
// model.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import type { Agent } from "../src/agent/agent.js";
import { createApp, type AppOptions } from "../src/app.js";
import type { ProposalContent } from "../src/plans/planning.model.js";
import { PROBLEM_TYPE_BASE } from "./helpers.js";

const NOW = "2026-12-14T03:00:00.000Z";
const OWNER = "user-1";
const MEMBER = "user-2";
const OUTSIDER = "user-3";
const DAY = {
  date: "2026-12-15",
  startTime: "09:00",
  endTime: "20:00",
  startPlaceId: "p017",
};
const PLACES = ["p003", "p095", "p067", "p063", "p139", "p001", "p097", "p077"];

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const both = (itemId: string) => ({ itemId, qty: 1, forUserIds: [1, 2] });
const stop = (placeId: string, from: string, to: string, items: Json[]) => ({
  placeId,
  startsAt: `2026-12-15T${from}:00.000Z`,
  endsAt: `2026-12-15T${to}:00.000Z`,
  items,
});
// The schedule of planning.md section 7, local 09:30 to 18:30.
const VALID = [
  stop("p003", "02:30", "04:00", [both("p003-m1")]),
  stop("p095", "04:45", "05:45", [
    { itemId: "p095-m1", qty: 1, forUserIds: [1] },
    { itemId: "p095-m2", qty: 1, forUserIds: [2] },
  ]),
  stop("p063", "06:30", "08:00", [both("p063-m1")]),
  stop("p139", "08:30", "09:30", [both("p139-m1")]),
  stop("p067", "10:00", "11:30", [both("p067-m1")]),
];

const PROPOSAL: ProposalContent = {
  places: PLACES.map((placeId) => ({
    placeId,
    selection: "keep",
    scores: [
      { alias: "m1", score: 5, reason: "It is a fair match." },
      { alias: "m2", score: 6, reason: "It is a fair match." },
    ],
  })),
  dayFrame: [
    {
      date: DAY.date,
      blocks: [{ start: "09:00", end: "20:00", activity: "Visits" }],
    },
  ],
  warning: null,
};
const COUNTERS = { toolCalls: 4, repairRounds: 0, activeMs: 9_200 };
// Its draft is the first four stops of VALID, so saving VALID is one edit.
const agent: Agent = {
  propose: () =>
    Promise.resolve({ ok: true, counters: COUNTERS, content: PROPOSAL }),
  build: () =>
    Promise.resolve({
      ok: true,
      counters: COUNTERS,
      stops: [
        draftStop("p003", "09:30", "11:00", ["p003-m1", "m1", "m2"]),
        draftStop(
          "p095",
          "11:45",
          "12:45",
          ["p095-m1", "m1"],
          ["p095-m2", "m2"],
        ),
        draftStop("p063", "13:30", "15:00", ["p063-m1", "m1", "m2"]),
        draftStop("p139", "15:30", "16:30", ["p139-m1", "m1", "m2"]),
      ],
      cost: { perPersonCost: { m1: 185_000, m2: 195_000 }, totalVnd: 380_000 },
      warning: null,
    }),
};

function draftStop(
  place: string,
  start: string,
  end: string,
  ...lines: string[][]
) {
  const items = lines.map(([item, ...members]) => ({
    item: item!,
    qty: 1,
    for: members,
  }));
  return { date: DAY.date, place, start, end, items };
}

let app: FastifyInstance;
let now: Date;
let keys = 0;

async function start(options: Omit<AppOptions, "now" | "agent"> = {}) {
  now = new Date(NOW);
  app = createApp({ ...options, now: () => now, agent });
  const patched = await call(OWNER, "PATCH", "/v1/trips/100", { days: [DAY] });
  expect(patched.statusCode).toBe(200);
}

beforeEach(() => start());

function call(
  token: string | null,
  method: "GET" | "POST" | "PATCH",
  url: string,
  body?: unknown,
  key?: string,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: {
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...(key === undefined ? {} : { "idempotency-key": key }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
}

const save = (
  token: string,
  planId: number,
  body: Json,
  key = `key-${++keys}`,
) => call(token, "POST", `/v2/plans/${planId}/save`, body, key);

function expectJson(response: LightMyRequestResponse, status: number): Json {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toContain("application/json");
  return response.json<Json>();
}

function expectProblem(
  response: LightMyRequestResponse,
  status: number,
  slug: string,
): Json {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toContain(
    "application/problem+json",
  );
  const body = response.json<Json>();
  expect(body.type).toBe(PROBLEM_TYPE_BASE + slug);
  return body;
}

async function manualPlan(token = OWNER, tripId = 100): Promise<Json> {
  return expectJson(
    await call(token, "POST", `/v2/trips/${tripId}/plans`),
    201,
  );
}

async function agentPlan(): Promise<Json> {
  const started = await call(OWNER, "POST", "/v1/trips/100/runs");
  const { proposal } = expectJson(started, 201);
  const url = `/v1/proposals/${proposal.id}`;
  const choices = PLACES.map((placeId) => ({ placeId, selection: "keep" }));
  expectJson(await call(OWNER, "POST", `${url}/confirm`, { choices }), 200);
  return expectJson(await call(OWNER, "POST", `${url}/build`), 201).plan;
}

async function savedAgentPlan(): Promise<Json> {
  const { id } = await agentPlan();
  return expectJson(await save(OWNER, id, { stops: VALID }), 200);
}

const REPORT = { revision: 1, stop: 0, reason: "closed" };
const report = (token: string | null, planId: number, body: unknown = REPORT) =>
  call(token, "POST", `/v2/plans/${planId}/reports`, body);
const list = async (token: string, url: string) =>
  expectJson(await call(token, "GET", url), 200);

describe("POST /v2/plans/{planId}/reports", () => {
  it("stores what the member saw, with the run behind the plan", async () => {
    const { id } = await savedAgentPlan();

    const created = expectJson(
      await report(MEMBER, id, { ...REPORT, stop: 1, note: "  Shut at 10. " }),
      201,
    );

    expect(created).toEqual({
      id: created.id,
      planId: id,
      planRevision: 1,
      stop: 1,
      placeId: "p095",
      startsAt: "2026-12-15T04:45:00.000Z",
      reason: "closed",
      note: "Shut at 10.",
      reporterId: 2,
      createdAt: NOW,
      runId: 1,
    });
  });

  it("shows up in the run's log and the plan's events, without the note", async () => {
    const { id } = await savedAgentPlan();
    const note = "Ask Lan, lan@example.com";
    const { id: reportId } = expectJson(
      await report(MEMBER, id, { ...REPORT, reason: "wrong-price", note }),
      201,
    );

    const logs = await list(MEMBER, "/v1/runs/1/logs");
    const events = await list(MEMBER, `/v2/plans/${id}/events`);

    const lines = (logs.items as Json[]).filter(
      ({ type }) => type === "problem-reported",
    );
    expect(lines).toMatchObject([{ runId: 1, planId: id, level: "info" }]);
    expect(lines[0]!.message).toContain("wrong-price");
    expect((events.items as Json[]).at(-1)).toMatchObject({
      type: "problem-reported",
      runId: 1,
      planId: id,
      payload: { reportId, planRevision: 1, stop: 0, reason: "wrong-price" },
    });
    expect(JSON.stringify([logs, events])).not.toMatch(/Lan|lan@|p003/);
  });

  it("has no run on a manual plan, only the plan's events", async () => {
    const { id } = await manualPlan();
    expectJson(await save(OWNER, id, { stops: VALID }), 200);

    const created = expectJson(await report(MEMBER, id), 201);

    expect(created).toMatchObject({ runId: null, note: null });
    const events = await list(MEMBER, `/v2/plans/${id}/events`);
    expect((events.items as Json[]).at(-1)).toMatchObject({
      type: "problem-reported",
      runId: null,
      planId: id,
    });
  });

  it("refuses a draft: to its owner by name, to others as missing", async () => {
    const { id } = await agentPlan();
    const draft = { ...REPORT, revision: 0 };

    expectProblem(await report(OWNER, id, draft), 409, "plan-not-saved");
    expectProblem(await report(MEMBER, id, draft), 404, "not-found");
  });

  it("refuses a report on an older revision", async () => {
    const { id } = await savedAgentPlan();
    const stops = VALID.slice(1);
    expectJson(await save(OWNER, id, { revision: 1, stops }), 200);

    expectProblem(await report(MEMBER, id), 409, "revision-conflict");
    expect(await list(MEMBER, `/v2/plans/${id}/reports`)).toMatchObject({
      total: 0,
    });
  });

  it.each<[string, Json]>([
    ["/revision", { ...REPORT, revision: "1" }],
    ["/revision", { ...REPORT, revision: undefined }],
    ["/stop", { ...REPORT, stop: 5 }],
    ["/stop", { ...REPORT, stop: -1 }],
    ["/stop", { ...REPORT, stop: 0.5 }],
    ["/reason", { ...REPORT, reason: "boring" }],
    ["/note", { ...REPORT, note: "   " }],
    ["/note", { ...REPORT, note: "x".repeat(501) }],
    ["/note", { ...REPORT, note: 7 }],
  ])("refuses a bad %s in %j", async (pointer, body) => {
    const { id } = await savedAgentPlan();

    const problem = expectProblem(
      await report(MEMBER, id, body),
      400,
      "validation",
    );

    expect(problem.errors).toMatchObject([{ pointer }]);
  });

  it("takes a note of 500 characters, or null", async () => {
    const { id } = await savedAgentPlan();

    for (const note of ["é".repeat(500), null]) {
      expectJson(await report(MEMBER, id, { ...REPORT, note }), 201);
    }
  });
});

describe("the report lists", () => {
  it("are the group's, newest first", async () => {
    const { id } = await savedAgentPlan();
    const first = expectJson(await report(MEMBER, id), 201);
    const second = expectJson(await report(OWNER, id), 201);

    for (const token of [OWNER, MEMBER]) {
      for (const url of [`/v2/plans/${id}/reports`, "/v2/groups/1/reports"]) {
        expect(await list(token, url)).toEqual({
          items: [second, first],
          page: 1,
          pageSize: 20,
          total: 2,
        });
      }
    }
    expect(
      await list(OWNER, "/v2/groups/1/reports?page=2&pageSize=1"),
    ).toMatchObject({ items: [first], total: 2 });
    expectProblem(
      await call(OWNER, "GET", "/v2/groups/1/reports?page=0"),
      400,
      "validation",
    );
  });

  it("and reporting are closed to outsiders, as if nothing existed", async () => {
    const { id } = await savedAgentPlan();

    for (const [method, url] of [
      ["GET", (key: number) => `/v2/plans/${key}/reports`],
      ["POST", (key: number) => `/v2/plans/${key}/reports`],
    ] as const) {
      const body = method === "POST" ? REPORT : undefined;
      const hidden = await call(OUTSIDER, method, url(id), body);
      const missing = await call(OUTSIDER, method, url(9999), body);
      expectProblem(hidden, 404, "not-found");
      expect(hidden.json()).toEqual(missing.json());
    }
    expectProblem(
      await call(OUTSIDER, "GET", "/v2/groups/1/reports"),
      404,
      "not-found",
    );
    expectProblem(await report(null, id), 401, "unauthenticated");
  });
});
