// The planning endpoints, from docs/contract/planning.md: start a run,
// confirmation 1, build, and the reads and lists of plans. Save v2 has its
// own tests. Everything goes through createApp() and app.inject, with no
// network, database or real model.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import type { Agent } from "../src/agent/agent.js";
import { createApp, type AppOptions } from "../src/app.js";
import type {
  ProposalContent,
  RunCounters,
} from "../src/plans/planning.model.js";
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

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let now: Date;
let app: FastifyInstance;

async function start(options: Omit<AppOptions, "now"> = {}) {
  now = new Date(NOW);
  app = createApp({ ...options, now: () => now });
  const patched = await call(OWNER, "PATCH", "/v1/trips/100", { days: [DAY] });
  expect(patched.statusCode).toBe(200);
}

function call(
  token: string | null,
  method: "GET" | "POST" | "PATCH",
  url: string,
  body?: unknown,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: {
      ...(token === null ? {} : { authorization: `Bearer ${token}` }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined
      ? {}
      : { payload: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

function expectJson(response: LightMyRequestResponse, status: number): Json {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toContain("application/json");
  return response.json<Json>();
}

function expectProblem(
  response: LightMyRequestResponse,
  status: number,
  slug: string,
) {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toContain(
    "application/problem+json",
  );
  expect(response.json<Json>().type).toBe(PROBLEM_TYPE_BASE + slug);
}

async function startRun(token = OWNER) {
  return expectJson(await call(token, "POST", "/v1/trips/100/runs"), 201);
}

function choicesOf(proposal: Json, pick: (index: number) => string) {
  return (proposal.places as Json[]).map((place, index) => ({
    placeId: place.placeId as string,
    selection: pick(index),
  }));
}

// Pins the second-lowest place, which a day rarely reaches without a pin,
// and removes the best one. Not the lowest: with the offline agent that is
// a show open only for its own visit length, which no schedule can hold.
function pinLowRemoveFirst(proposal: Json) {
  const low = proposal.places.length - 2;
  return choicesOf(proposal, (index) =>
    index === low ? "pin" : index === 0 ? "remove" : "keep",
  );
}

async function confirmed(token = OWNER) {
  const { run, proposal } = await startRun(token);
  const choices = pinLowRemoveFirst(proposal);
  const url = `/v1/proposals/${proposal.id}/confirm`;
  expectJson(await call(token, "POST", url, { choices }), 200);
  return { run, proposal, choices };
}

async function built(token = OWNER) {
  const flow = await confirmed(token);
  const url = `/v1/proposals/${flow.proposal.id}/build`;
  const body = expectJson(await call(token, "POST", url), 201);
  return { ...flow, ...(body as { run: Json; plan: Json }) };
}

// A fake agent with a fixed proposal over group 1 (m1, m2), for the cases
// the offline agent cannot reach: a limit, a stop, a slow run.
const PLACES = [
  "p003",
  "p095",
  "p067",
  "p063",
  "p139",
  "p001",
  "p097",
  "p077",
  "p054",
];
const COUNTERS: RunCounters = {
  toolCalls: 4,
  repairRounds: 0,
  activeMs: 9_200,
};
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
const TIME_LIMIT = {
  code: "time-limit",
  detail: "The agent ran out of time, so this is its best draft so far.",
} as const;

function fakeAgent(
  overrides: Partial<Agent> = {},
): Agent & { builds: number; built: ProposalContent[] } {
  const agent = {
    builds: 0,
    built: [] as ProposalContent[],
    propose: () =>
      Promise.resolve({
        ok: true as const,
        counters: COUNTERS,
        content: PROPOSAL,
      }),
    build: (_context: unknown, proposal: ProposalContent) => {
      agent.builds += 1;
      agent.built.push(proposal);
      return Promise.resolve({
        ok: true as const,
        counters: { ...COUNTERS, toolCalls: 12 },
        stops: [
          {
            date: DAY.date,
            place: "p003",
            start: "09:30",
            end: "11:00",
            items: [{ item: "p003-m1", qty: 1, for: ["m1", "m2"] }],
          },
        ],
        cost: { perPersonCost: { m1: 60_000, m2: 60_000 }, totalVnd: 120_000 },
        warning: TIME_LIMIT,
      });
    },
    ...overrides,
  };
  return agent;
}

describe("planning", () => {
  beforeEach(() => start());

  describe("signing in", () => {
    it.each([
      ["POST", "/v1/trips/100/runs"],
      ["GET", "/v1/runs/1"],
      ["GET", "/v1/proposals/1"],
      ["POST", "/v1/proposals/1/confirm"],
      ["POST", "/v1/proposals/1/build"],
      ["GET", "/v2/plans/1"],
      ["GET", "/v2/plans"],
      ["GET", "/v2/groups/1/plans"],
    ] as const)("%s %s answers 401 with no token", async (method, url) => {
      expectProblem(await call(null, method, url), 401, "unauthenticated");
    });
  });

  describe("POST /v1/trips/{tripId}/runs", () => {
    it("proposes 8 to 12 places, all kept, scored for every member", async () => {
      const { run, proposal } = await startRun();

      expect(run).toMatchObject({
        tripId: 100,
        status: "proposed",
        proposalId: proposal.id,
        planId: null,
        createdAt: NOW,
      });
      expect(run.toolCalls).toBeLessThanOrEqual(12);
      expect(run.repairRounds).toBe(0);
      expect(proposal).toMatchObject({
        runId: run.id,
        tripId: 100,
        status: "proposed",
        confirmedAt: null,
      });
      expect(proposal.places.length).toBeGreaterThanOrEqual(8);
      expect(proposal.places.length).toBeLessThanOrEqual(12);
      for (const place of proposal.places as Json[]) {
        expect(place.selection).toBe("keep");
        expect((place.scores as Json[]).map(({ userId }) => userId)).toEqual([
          1, 2,
        ]);
      }
      expect(proposal.dayFrame.map(({ date }: Json) => date)).toEqual([
        DAY.date,
      ]);
    });

    it("lets any member start a run, which only they can read", async () => {
      const { run, proposal } = await startRun(MEMBER);

      expectJson(await call(MEMBER, "GET", `/v1/runs/${run.id}`), 200);
      expectProblem(
        await call(OWNER, "GET", `/v1/proposals/${proposal.id}`),
        404,
        "not-found",
      );
    });

    it("hides the trip from someone outside the group", async () => {
      expectProblem(
        await call(OUTSIDER, "POST", "/v1/trips/100/runs"),
        404,
        "not-found",
      );
      expectProblem(
        await call(OWNER, "POST", "/v1/trips/999/runs"),
        404,
        "not-found",
      );
    });

    it("refuses a second run while the first is working", async () => {
      let finish = () => {};
      const slow = fakeAgent({
        propose: () =>
          new Promise((resolve) => {
            finish = () =>
              resolve({ ok: true, counters: COUNTERS, content: PROPOSAL });
          }),
      });
      await start({ agent: slow });

      const first = call(OWNER, "POST", "/v1/trips/100/runs");
      await new Promise((resolve) => setTimeout(resolve, 20));
      expectProblem(
        await call(OWNER, "POST", "/v1/trips/100/runs"),
        409,
        "run-in-progress",
      );
      finish();
      expect((await first).statusCode).toBe(201);
    });

    it("refuses a trip whose date has passed", async () => {
      now = new Date("2026-12-16T03:00:00.000Z");

      expectProblem(
        await call(OWNER, "POST", "/v1/trips/100/runs"),
        409,
        "trip-in-past",
      );
    });

    it("limits the runs of a user each day", async () => {
      await start({ agent: fakeAgent(), runsPerDay: 1 });
      await startRun();

      expectProblem(
        await call(OWNER, "POST", "/v1/trips/100/runs"),
        429,
        "run-quota-exceeded",
      );
      await startRun(MEMBER);
    });

    it("answers run-interrupted when the agent ends with nothing", async () => {
      const stopped = fakeAgent({
        propose: () =>
          Promise.resolve({
            ok: false,
            counters: { ...COUNTERS, toolCalls: 12 },
            warning: { code: "tool-limit", detail: "No tool calls left." },
          }),
      });
      await start({ agent: stopped });

      expectProblem(
        await call(OWNER, "POST", "/v1/trips/100/runs"),
        409,
        "run-interrupted",
      );
    });
  });

  describe("reading a run and a proposal", () => {
    it("shows them to their owner only", async () => {
      const { run, proposal } = await startRun();

      expect(
        expectJson(await call(OWNER, "GET", `/v1/runs/${run.id}`), 200),
      ).toEqual(run);
      expect(
        expectJson(
          await call(OWNER, "GET", `/v1/proposals/${proposal.id}`),
          200,
        ),
      ).toEqual(proposal);
      for (const token of [MEMBER, OUTSIDER]) {
        for (const url of [
          `/v1/runs/${run.id}`,
          `/v1/proposals/${proposal.id}`,
        ]) {
          expectProblem(await call(token, "GET", url), 404, "not-found");
        }
      }
    });

    it("answers a bad id like a missing one", async () => {
      for (const url of ["/v1/runs/0", "/v1/runs/abc", "/v1/proposals/999"]) {
        expectProblem(await call(OWNER, "GET", url), 404, "not-found");
      }
    });
  });

  describe("POST /v1/proposals/{proposalId}/confirm", () => {
    it("stores the choices and confirms", async () => {
      const { proposal } = await startRun();
      const choices = pinLowRemoveFirst(proposal);

      const body = expectJson(
        await call(OWNER, "POST", `/v1/proposals/${proposal.id}/confirm`, {
          choices,
        }),
        200,
      );

      expect(body.status).toBe("confirmed");
      expect(body.confirmedAt).toBe(NOW);
      expect(
        body.places.map(({ placeId, selection }: Json) => ({
          placeId,
          selection,
        })),
      ).toEqual(choices);
    });

    it("hides the proposal from another member", async () => {
      const { proposal } = await startRun();
      const choices = pinLowRemoveFirst(proposal);

      expectProblem(
        await call(MEMBER, "POST", `/v1/proposals/${proposal.id}/confirm`, {
          choices,
        }),
        404,
        "not-found",
      );
    });

    it("refuses choices that do not list every place once", async () => {
      const { proposal } = await startRun();
      const url = `/v1/proposals/${proposal.id}/confirm`;
      const choices = choicesOf(proposal, () => "keep");
      const bad = [
        {},
        { choices: "keep" },
        { choices: choices.slice(1) },
        { choices: [...choices, choices[0]] },
        {
          choices: [
            ...choices.slice(1),
            { placeId: "p999", selection: "keep" },
          ],
        },
        {
          choices: choices.map((choice) => ({ ...choice, selection: "maybe" })),
        },
        { choices: choicesOf(proposal, () => "remove") },
      ];

      for (const body of bad) {
        expectProblem(await call(OWNER, "POST", url, body), 400, "validation");
      }
      expectProblem(await call(OWNER, "POST", url, "{"), 400, "invalid-json");
      expect(
        expectJson(
          await call(OWNER, "GET", `/v1/proposals/${proposal.id}`),
          200,
        ).status,
      ).toBe("proposed");
    });

    it("answers the same choices again with the same proposal", async () => {
      const { proposal, choices } = await confirmed();
      const url = `/v1/proposals/${proposal.id}/confirm`;

      const again = expectJson(
        await call(OWNER, "POST", url, { choices }),
        200,
      );

      expect(again.status).toBe("confirmed");
      expect(again.confirmedAt).toBe(NOW);
    });

    it("refuses other choices once confirmed", async () => {
      const { proposal } = await confirmed();
      const url = `/v1/proposals/${proposal.id}/confirm`;
      const choices = choicesOf(proposal, () => "keep");

      expectProblem(
        await call(OWNER, "POST", url, { choices }),
        409,
        "proposal-confirmed",
      );
    });

    it("refuses a proposal whose trip changed", async () => {
      const { proposal } = await startRun();
      await call(OWNER, "PATCH", "/v1/trips/100", {
        days: [{ ...DAY, endTime: "21:00" }],
      });

      expectProblem(
        await call(OWNER, "POST", `/v1/proposals/${proposal.id}/confirm`, {
          choices: pinLowRemoveFirst(proposal),
        }),
        409,
        "stale-context",
      );
    });
  });

  describe("POST /v1/proposals/{proposalId}/build", () => {
    it("refuses to build before confirmation 1", async () => {
      const { proposal } = await startRun();

      expectProblem(
        await call(OWNER, "POST", `/v1/proposals/${proposal.id}/build`),
        409,
        "proposal-not-confirmed",
      );
    });

    it("builds a private draft with every pin and no removed place", async () => {
      const { run, plan, choices } = await built();
      const placeIds = (plan.stops as Json[]).map(({ placeId }) => placeId);
      const pinned = choices.find(({ selection }) => selection === "pin");
      const removed = choices.find(({ selection }) => selection === "remove");

      expect(placeIds).toContain(pinned!.placeId);
      expect(placeIds).not.toContain(removed!.placeId);
      expect(plan).toMatchObject({
        tripId: 100,
        ownerId: 1,
        tripRevision: 2,
        status: "draft",
        revision: 0,
        savedAt: null,
        requestSnapshot: null,
      });
      expect(run).toMatchObject({ status: "finished", planId: plan.id });
      expect(run.toolCalls).toBeLessThanOrEqual(12);
      expect(run.repairRounds).toBeLessThanOrEqual(2);
      expect(run.seconds).toBeLessThanOrEqual(90);
    });

    it("gives the money from compute_cost, for each member", async () => {
      const { plan } = await built();
      const costs = plan.memberCosts as Json[];

      expect(costs.map(({ userId }) => userId)).toEqual([1, 2]);
      expect(plan.totalVnd).toBe(
        costs.reduce((sum, { costVnd }) => sum + (costVnd as number), 0),
      );
      for (const stop of plan.stops as Json[]) {
        expect(stop.startsAt).toMatch(/^2026-12-15T\d\d:\d\d:00\.000Z$/);
        for (const item of stop.items as Json[]) {
          expect(item.itemId.startsWith(`${stop.placeId}-`)).toBe(true);
          expect(Number.isSafeInteger(item.priceVnd)).toBe(true);
          expect(item.forUserIds.length).toBeGreaterThan(0);
        }
      }
    });

    it("hands the agent the confirmed pins and removals", async () => {
      const agent = fakeAgent();
      await start({ agent });
      const { choices } = await built();

      expect(
        agent.built[0]!.places.map(({ placeId, selection }) => ({
          placeId,
          selection,
        })),
      ).toEqual(choices);
    });

    it("answers a second build with the same draft and no new run", async () => {
      const agent = fakeAgent();
      await start({ agent });
      const { proposal, plan } = await built();

      const again = expectJson(
        await call(OWNER, "POST", `/v1/proposals/${proposal.id}/build`),
        200,
      );

      expect(again.plan).toEqual(plan);
      expect(agent.builds).toBe(1);
    });

    it("keeps a limit warning on a draft that is still private", async () => {
      await start({ agent: fakeAgent() });
      const { plan } = await built();

      expect(plan.warning).toEqual(TIME_LIMIT);
      expect(plan.status).toBe("draft");
      expect(plan.memberCosts).toEqual([
        { userId: 1, costVnd: 60_000 },
        { userId: 2, costVnd: 60_000 },
      ]);
      expect(plan.totalVnd).toBe(120_000);
      expect(
        expectJson(await call(MEMBER, "GET", "/v2/groups/1/plans"), 200).total,
      ).toBe(0);
    });

    it("hides the proposal from another member", async () => {
      const { proposal } = await confirmed();

      expectProblem(
        await call(MEMBER, "POST", `/v1/proposals/${proposal.id}/build`),
        404,
        "not-found",
      );
    });

    it("refuses a proposal whose trip changed after confirmation", async () => {
      const { proposal } = await confirmed();
      await call(OWNER, "PATCH", "/v1/trips/100", {
        days: [{ ...DAY, endTime: "21:00" }],
      });

      expectProblem(
        await call(OWNER, "POST", `/v1/proposals/${proposal.id}/build`),
        409,
        "stale-context",
      );
    });
  });

  describe("reading plans", () => {
    it("shows a draft to its owner and to nobody else", async () => {
      const { plan, run } = await built();

      expect(
        expectJson(await call(OWNER, "GET", `/v2/plans/${plan.id}`), 200),
      ).toEqual(plan);
      for (const token of [MEMBER, OUTSIDER]) {
        for (const url of [`/v2/plans/${plan.id}`, `/v1/runs/${run.id}`]) {
          expectProblem(await call(token, "GET", url), 404, "not-found");
        }
      }
      expectProblem(
        await call(OWNER, "GET", "/v2/plans/999"),
        404,
        "not-found",
      );
    });

    it("lists the caller's own drafts", async () => {
      const { plan } = await built();

      const own = expectJson(await call(OWNER, "GET", "/v2/plans"), 200);
      expect(own).toMatchObject({ page: 1, pageSize: 20, total: 1 });
      expect(own.items).toEqual([plan]);

      const other = expectJson(await call(MEMBER, "GET", "/v2/plans"), 200);
      expect(other).toMatchObject({ items: [], total: 0 });
    });

    it("never lists a draft for the group", async () => {
      await built();

      for (const token of [OWNER, MEMBER]) {
        expect(
          expectJson(await call(token, "GET", "/v2/groups/1/plans"), 200),
        ).toEqual({ items: [], page: 1, pageSize: 20, total: 0 });
      }
      expectProblem(
        await call(OUTSIDER, "GET", "/v2/groups/1/plans"),
        404,
        "not-found",
      );
    });

    it("refuses a bad page", async () => {
      expectProblem(
        await call(OWNER, "GET", "/v2/plans?page=0"),
        400,
        "validation",
      );
    });
  });
});
