// Manual plans, editing a saved plan together and plan events, from
// docs/contract/schedules.md and save-plan-v2.md. Through createApp() and
// app.inject only, with no network, database or real model.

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
const SHORTER = VALID.slice(0, 4);
const replaced = (placeId: string, change: Json) =>
  VALID.map((entry) =>
    entry.placeId === placeId ? { ...entry, ...change } : entry,
  );
const OVER_CAP = replaced("p095", {
  items: [
    { itemId: "p095-m2", qty: 5, forUserIds: [2] },
    { itemId: "p095-m1", qty: 1, forUserIds: [1] },
  ],
});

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

const read = async (token: string, planId: number) =>
  expectJson(await call(token, "GET", `/v2/plans/${planId}`), 200);
const events = async (token: string, planId: number) =>
  expectJson(await call(token, "GET", `/v2/plans/${planId}/events`), 200)
    .items as Json[];

describe("POST /v2/trips/{tripId}/plans", () => {
  it("creates an empty private draft without a run", async () => {
    const plan = await manualPlan();

    expect(plan).toEqual({
      id: plan.id,
      tripId: 100,
      ownerId: 1,
      datasetVersionId: 1,
      mode: "manual",
      proposalId: null,
      tripRevision: 2,
      status: "draft",
      revision: 0,
      savedAt: null,
      updatedBy: null,
      requestSnapshot: null,
      stops: [],
      memberCosts: [
        { userId: 1, costVnd: 0 },
        { userId: 2, costVnd: 0 },
      ],
      totalVnd: 0,
      warning: null,
    });
    expectProblem(await call(OWNER, "GET", "/v1/runs/1"), 404, "not-found");
  });

  it("hides the draft from everyone else, as if it did not exist", async () => {
    const { id } = await manualPlan();

    for (const token of [MEMBER, OUTSIDER]) {
      for (const path of ["", "/events"]) {
        const hidden = await call(token, "GET", `/v2/plans/${id}${path}`);
        const missing = await call(token, "GET", `/v2/plans/9999${path}`);
        expectProblem(hidden, 404, "not-found");
        expect(hidden.json()).toEqual(missing.json());
      }
      expectProblem(await save(token, id, { stops: VALID }), 404, "not-found");
    }
    const list = await call(OWNER, "GET", "/v2/groups/1/plans");
    expect(expectJson(list, 200)).toMatchObject({ items: [], total: 0 });
  });

  it("is open to any member, who then owns the plan", async () => {
    expect(await manualPlan(MEMBER)).toMatchObject({ ownerId: 2 });
  });

  it("needs a token, a visible trip and dates to come", async () => {
    const url = "/v2/trips/100/plans";

    expectProblem(await call(null, "POST", url), 401, "unauthenticated");
    expectProblem(await call(OUTSIDER, "POST", url), 404, "not-found");
    expectProblem(
      await call(OWNER, "POST", "/v2/trips/9999/plans"),
      404,
      "not-found",
    );
    now = new Date("2026-12-16T03:00:00.000Z");
    expectProblem(await call(OWNER, "POST", url), 409, "trip-in-past");
  });

  it("does not use up the day's runs", async () => {
    await start({ runsPerDay: 1 });
    await manualPlan();
    await manualPlan();

    expectJson(await call(OWNER, "POST", "/v1/trips/100/runs"), 201);
  });
});

describe("saving a manual plan", () => {
  it("is costed by the server and shared with the group", async () => {
    const { id } = await manualPlan();

    const plan = expectJson(
      await save(OWNER, id, { revision: 0, stops: VALID, totalVnd: 1 }),
      200,
    );

    expect(plan).toMatchObject({
      mode: "manual",
      proposalId: null,
      status: "saved",
      revision: 1,
      updatedBy: 1,
      totalVnd: 380_000,
      memberCosts: [
        { userId: 1, costVnd: 185_000 },
        { userId: 2, costVnd: 195_000 },
      ],
    });
    expect(await read(MEMBER, id)).toEqual(plan);
  });

  it.each<[string, unknown]>([
    ["empty-day", []],
    ["no-item", replaced("p003", { items: [] })],
    ["unknown-item", replaced("p003", { items: [both("p003-m99")] })],
    [
      "unknown-place",
      [...VALID, stop("p999", "12:00", "12:30", [both("p999-m1")])],
    ],
    [
      "closed",
      replaced("p003", {
        startsAt: "2026-12-15T11:30:00.000Z",
        endsAt: "2026-12-15T12:30:00.000Z",
      }),
    ],
    ["travel-time", replaced("p095", { startsAt: "2026-12-15T04:00:00.000Z" })],
    ["over-member-cap", OVER_CAP],
  ])("refuses %s, like an agent's plan", async (code, stops) => {
    const { id } = await manualPlan();

    const problem = expectProblem(
      await save(OWNER, id, { stops: stops as Json[] }),
      422,
      "plan-rejected",
    );

    expect((problem.errors as Json[]).map((error) => error.code)).toContain(
      code,
    );
    expect(await read(OWNER, id)).toMatchObject({
      status: "draft",
      revision: 0,
      stops: [],
    });
  });

  it("refuses a draft started before the trip changed", async () => {
    const { id } = await manualPlan();
    const days = [{ ...DAY, endTime: "21:00" }];
    await call(OWNER, "PATCH", "/v1/trips/100", { days });

    expectProblem(
      await save(OWNER, id, { stops: VALID }),
      409,
      "stale-context",
    );
  });
});

describe("editing a saved plan together", () => {
  it("lets another member save, and names them", async () => {
    const { id } = await savedAgentPlan();

    const plan = expectJson(
      await save(MEMBER, id, { revision: 1, stops: SHORTER }),
      200,
    );

    expect(plan).toMatchObject({ revision: 2, ownerId: 1, updatedBy: 2 });
    expect(await read(OWNER, id)).toEqual(plan);
  });

  it("checks a member's edit against every rule again", async () => {
    const before = await savedAgentPlan();

    expectProblem(
      await save(MEMBER, before.id, { revision: 1, stops: OVER_CAP }),
      422,
      "plan-rejected",
    );
    expect(await read(OWNER, before.id)).toEqual(before);
  });

  it("refuses the second of two edits of the same revision", async () => {
    const { id } = await savedAgentPlan();
    const first = expectJson(
      await save(MEMBER, id, { revision: 1, stops: SHORTER }),
      200,
    );

    expectProblem(
      await save(OWNER, id, { revision: 1, stops: VALID }),
      409,
      "revision-conflict",
    );
    expect(await read(OWNER, id)).toEqual(first);
    // Having seen the other edit, the owner may still choose their own.
    expectJson(await save(OWNER, id, { revision: 2, stops: VALID }), 200);
  });

  it("lets only one of two edits sent together through", async () => {
    const { id } = await savedAgentPlan();

    const answers = await Promise.all([
      save(OWNER, id, { revision: 1, stops: SHORTER }),
      save(MEMBER, id, { revision: 1, stops: VALID }),
    ]);

    expect(answers.map(({ statusCode }) => statusCode).sort()).toEqual([
      200, 409,
    ]);
    expect(await read(OWNER, id)).toMatchObject({ revision: 2 });
  });

  it("answers a double press once, even sent together", async () => {
    const { id } = await savedAgentPlan();
    const body = { revision: 1, stops: SHORTER };

    const answers = await Promise.all([
      save(OWNER, id, body, "twice"),
      save(OWNER, id, body, "twice"),
    ]);

    expect(answers.map(({ statusCode }) => statusCode)).toEqual([200, 200]);
    expect(answers[0].json()).toEqual(answers[1].json());
    expect(await read(OWNER, id)).toMatchObject({ revision: 2 });
  });

  it("still replays a key after someone else saved", async () => {
    const { id } = await savedAgentPlan();
    const mine = { revision: 1, stops: SHORTER };
    const first = await save(OWNER, id, mine, "mine");
    expectJson(await save(MEMBER, id, { revision: 2, stops: VALID }), 200);

    const again = await save(OWNER, id, mine, "mine");

    expect(again.headers["idempotent-replayed"]).toBe("true");
    expect(again.json()).toEqual(first.json());
    expect(await read(OWNER, id)).toMatchObject({ revision: 3 });
  });

  it.each([undefined, null, -1, 1.5, "1"])(
    "refuses the revision %j on a saved plan",
    async (revision) => {
      const { id } = await savedAgentPlan();

      const problem = expectProblem(
        await save(MEMBER, id, { revision, stops: VALID }),
        400,
        "validation",
      );

      expect(problem.errors).toMatchObject([{ pointer: "/revision" }]);
    },
  );

  it("stays closed to anyone outside the group", async () => {
    const { id } = await savedAgentPlan();

    const hidden = await save(OUTSIDER, id, { revision: 1, stops: VALID });
    const missing = await save(OUTSIDER, 9999, { revision: 1, stops: VALID });

    expectProblem(hidden, 404, "not-found");
    expect(hidden.json()).toEqual(missing.json());
  });
});

describe("GET /v2/plans/{planId}/events", () => {
  it("times an agent's plan from the start of its run to Save", async () => {
    const { id } = await agentPlan();
    now = new Date("2026-12-14T03:02:10.000Z");
    await save(OWNER, id, { stops: OVER_CAP });
    await save(OWNER, id, { stops: VALID }, "saved");
    await save(OWNER, id, { stops: VALID }, "saved");

    expect(await events(OWNER, id)).toEqual([
      {
        at: NOW,
        level: "info",
        service: "api",
        type: "request-opened",
        runId: 1,
        planId: null,
        payload: { mode: "agent", tripId: 100 },
      },
      {
        at: now.toISOString(),
        level: "warn",
        service: "api",
        type: "save-refused",
        runId: 1,
        planId: id,
        payload: { mode: "agent", codes: ["over-member-cap"] },
      },
      {
        at: now.toISOString(),
        level: "info",
        service: "api",
        type: "save-accepted",
        runId: 1,
        planId: id,
        payload: { mode: "agent", revision: 1, edits: 1 },
      },
    ]);
  });

  it("times a manual plan from its creation to Save", async () => {
    const { id } = await manualPlan();
    await save(OWNER, id, { stops: VALID });

    expect(await events(OWNER, id)).toMatchObject([
      {
        type: "request-opened",
        runId: null,
        planId: id,
        payload: { mode: "manual", tripId: 100 },
      },
      {
        type: "save-accepted",
        runId: null,
        planId: id,
        payload: { mode: "manual", revision: 1, edits: 5 },
      },
    ]);
  });

  it("holds no place, name or email address", async () => {
    const { id } = await savedAgentPlan();

    const text = JSON.stringify(await events(OWNER, id));

    expect(text).not.toMatch(/p\d{3}|Member|@/);
  });

  it("is open to the group after Save, and to ops viewers", async () => {
    await start({ opsViewerIds: [3] });
    const { id } = await agentPlan();
    expect(await events(OUTSIDER, id)).toHaveLength(1);
    expectProblem(
      await call(MEMBER, "GET", `/v2/plans/${id}/events`),
      404,
      "not-found",
    );

    await save(OWNER, id, { stops: VALID });

    expect(await events(MEMBER, id)).toHaveLength(2);
  });
});
