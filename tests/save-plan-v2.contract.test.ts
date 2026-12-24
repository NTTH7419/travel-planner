// POST /v2/plans/{planId}/save, from docs/contract/save-plan-v2.md, with the
// draft of docs/contract/planning.md section 7. Through createApp() and
// app.inject only, with no network, database or real model.
//
// The draft comes from a fake agent; Save never trusts it anyway. Every body
// below is what a screen, or someone skipping it, could send.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import type { Agent } from "../src/agent/agent.js";
import { createApp } from "../src/app.js";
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
const CHOICES = PLACES.map((placeId) => ({
  placeId,
  selection:
    placeId === "p063" ? "pin" : placeId === "p054" ? "remove" : "keep",
}));

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

// The draft of planning.md section 7, local 09:30 to 18:30 on 15 December.
const stop = (
  placeId: string,
  startsAt: string,
  endsAt: string,
  items: Json[],
) => ({
  placeId,
  startsAt: `2026-12-15T${startsAt}:00.000Z`,
  endsAt: `2026-12-15T${endsAt}:00.000Z`,
  items,
});
const both = (itemId: string) => ({ itemId, qty: 1, forUserIds: [1, 2] });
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
const agent: Agent = {
  propose: () =>
    Promise.resolve({ ok: true, counters: COUNTERS, content: PROPOSAL }),
  build: () =>
    Promise.resolve({
      ok: true,
      counters: { ...COUNTERS, toolCalls: 9 },
      stops: [
        {
          date: DAY.date,
          place: "p063",
          start: "13:30",
          end: "15:00",
          items: [{ item: "p063-m1", qty: 1, for: ["m1", "m2"] }],
        },
      ],
      cost: { perPersonCost: { m1: 0, m2: 0 }, totalVnd: 0 },
      warning: null,
    }),
};

let app: FastifyInstance;
let planId: number;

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
    ...(body === undefined
      ? {}
      : { payload: typeof body === "string" ? body : JSON.stringify(body) }),
  });
}

let keys = 0;
function save(
  stops: unknown,
  token = OWNER,
  key = `key-${++keys}`,
  revision?: number, // needed once the plan is saved
) {
  const body = { revision, stops };
  return call(token, "POST", `/v2/plans/${planId}/save`, body, key);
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
): Json {
  expect(response.statusCode).toBe(status);
  expect(response.headers["content-type"]).toContain(
    "application/problem+json",
  );
  const body = response.json<Json>();
  expect(body.type).toBe(PROBLEM_TYPE_BASE + slug);
  return body;
}

// A refusal that names the rule.
async function expectRule(stops: unknown, code: string) {
  const body = expectProblem(await save(stops), 422, "plan-rejected");
  expect((body.errors as Json[]).map((error) => error.code)).toContain(code);
}

async function groupTotal(token: string) {
  return expectJson(await call(token, "GET", "/v2/groups/1/plans"), 200).total;
}

beforeEach(async () => {
  const now = new Date(NOW);
  app = createApp({ now: () => now, agent });
  expect(
    (await call(OWNER, "PATCH", "/v1/trips/100", { days: [DAY] })).statusCode,
  ).toBe(200);
  const started = await call(OWNER, "POST", "/v1/trips/100/runs");
  const { proposal } = expectJson(started, 201);
  const url = `/v1/proposals/${proposal.id}`;
  expectJson(
    await call(OWNER, "POST", `${url}/confirm`, { choices: CHOICES }),
    200,
  );
  planId = expectJson(await call(OWNER, "POST", `${url}/build`), 201).plan.id;
});

describe("POST /v2/plans/{planId}/save", () => {
  describe("a valid schedule", () => {
    it("is saved, priced and costed by the server", async () => {
      const plan = expectJson(await save(VALID), 200);

      expect(plan).toMatchObject({
        id: planId,
        tripId: 100,
        ownerId: 1,
        tripRevision: 2,
        status: "saved",
        revision: 1,
        savedAt: NOW,
        memberCosts: [
          { userId: 1, costVnd: 185_000 },
          { userId: 2, costVnd: 195_000 },
        ],
        totalVnd: 380_000,
      });
      expect(plan.stops[1].items).toEqual([
        { itemId: "p095-m1", qty: 1, forUserIds: [1], priceVnd: 85_000 },
        { itemId: "p095-m2", qty: 1, forUserIds: [2], priceVnd: 95_000 },
      ]);
      expect(plan.requestSnapshot).toMatchObject({
        asOf: "2026-12-14",
        tripRevision: 2,
        datasetVersionId: 1,
        days: [DAY],
        budget: {
          mode: "group",
          totalBudgetVnd: 2_000_000,
          members: [
            { userId: 1, capVnd: 400_000 },
            { userId: 2, capVnd: 600_000 },
          ],
        },
      });
      expect(JSON.stringify(plan)).not.toMatch(/"m1"|"m2"/);
    });

    it("ignores prices and totals sent by the client", async () => {
      const cheap = VALID.map((entry) => ({
        ...entry,
        items: entry.items.map((item) => ({ ...item, priceVnd: 1 })),
      }));

      const plan = expectJson(
        await call(
          OWNER,
          "POST",
          `/v2/plans/${planId}/save`,
          { stops: cheap, totalVnd: 1 },
          "cheap",
        ),
        200,
      );

      expect(plan.totalVnd).toBe(380_000);
    });

    it("fills in one item for everyone when qty and recipients are left out", async () => {
      const short = VALID.map((entry) =>
        entry.placeId === "p095"
          ? entry
          : { ...entry, items: [{ itemId: entry.items[0].itemId }] },
      );

      const plan = expectJson(await save(short), 200);

      expect(plan.stops[0].items).toEqual([
        { itemId: "p003-m1", qty: 1, forUserIds: [1, 2], priceVnd: 60_000 },
      ]);
    });
  });

  describe("before Save", () => {
    it("shows the group nothing", async () => {
      expect(await groupTotal(OWNER)).toBe(0);
      expect(await groupTotal(MEMBER)).toBe(0);
      expectProblem(
        await call(MEMBER, "GET", `/v2/plans/${planId}`),
        404,
        "not-found",
      );
    });

    it("lets nobody but the owner save the draft", async () => {
      expectProblem(await save(VALID, MEMBER), 404, "not-found");
      expectProblem(await save(VALID, OUTSIDER), 404, "not-found");
      expect(await groupTotal(OWNER)).toBe(0);
    });
  });

  describe("after Save", () => {
    it("shares one schedule with the group", async () => {
      const plan = expectJson(await save(VALID), 200);

      for (const token of [OWNER, MEMBER]) {
        const list = expectJson(
          await call(token, "GET", "/v2/groups/1/plans"),
          200,
        );
        expect(list).toMatchObject({ total: 1, items: [plan] });
      }
      expect(
        expectJson(await call(MEMBER, "GET", `/v2/plans/${planId}`), 200),
      ).toEqual(plan);
      expectProblem(
        await call(OUTSIDER, "GET", `/v2/plans/${planId}`),
        404,
        "not-found",
      );
    });

    it("replays the same key and body without a new revision", async () => {
      const first = await save(VALID, OWNER, "same");
      const again = await save(VALID, OWNER, "same");

      expect(again.statusCode).toBe(200);
      expect(again.headers["idempotent-replayed"]).toBe("true");
      expect(first.headers["idempotent-replayed"]).toBeUndefined();
      expect(again.json()).toEqual(first.json());
      expect(await groupTotal(MEMBER)).toBe(1);
    });

    it("refuses the same key with another body", async () => {
      await save(VALID, OWNER, "same");

      expectProblem(
        await save(VALID.slice(0, 4), OWNER, "same"),
        422,
        "idempotency-key-reused",
      );
    });

    it("pressing Save twice still shares one schedule", async () => {
      await save(VALID);
      const second = expectJson(await save(VALID, OWNER, "second", 1), 200);

      expect(second.revision).toBe(2);
      expect(await groupTotal(MEMBER)).toBe(1);
    });

    it("lets another member save it, and nobody outside the group", async () => {
      await save(VALID);

      expectJson(await save(VALID, MEMBER, "member", 1), 200);
      expectProblem(
        await save(VALID, OUTSIDER, "outsider", 2),
        404,
        "not-found",
      );
    });
  });

  describe("requests that fail before the rules", () => {
    it("needs a token, a key and JSON", async () => {
      const url = `/v2/plans/${planId}/save`;
      expectProblem(
        await call(null, "POST", url, { stops: VALID }, "k"),
        401,
        "unauthenticated",
      );
      expectProblem(
        await call(OWNER, "POST", url, { stops: VALID }),
        400,
        "idempotency-key-missing",
      );
      expectProblem(
        await call(OWNER, "POST", url, "{", "k"),
        400,
        "invalid-json",
      );
      expectProblem(
        await call(OWNER, "POST", "/v2/plans/999/save", { stops: VALID }, "k"),
        404,
        "not-found",
      );
    });

    it("refuses a malformed schedule", async () => {
      const first = VALID[0]!;
      const bad = [
        undefined,
        [{ ...first, placeId: 3 }],
        [{ ...first, startsAt: "2026-12-15 02:30" }],
        [{ ...first, endsAt: first.startsAt }],
        [{ ...first, items: [{ itemId: "p003-m1", forUserIds: ["m1"] }] }],
        [{ ...first, items: [{ itemId: "p003-m1", forUserIds: [3] }] }],
        [{ ...first, items: [{ itemId: "p003-m1", qty: 0 }] }],
        [{ ...first, items: [{ itemId: "p003-m1", forUserIds: [1, 1] }] }],
      ];

      for (const stops of bad) {
        expectProblem(await save(stops), 400, "validation");
      }
    });
  });

  describe("the rules, on a schedule the user edited", () => {
    it("refuses a closed place", async () => {
      const late = VALID.map((entry) =>
        entry.placeId === "p003"
          ? {
              ...entry,
              startsAt: "2026-12-15T11:30:00.000Z",
              endsAt: "2026-12-15T12:30:00.000Z",
            }
          : entry,
      );
      await expectRule(late, "closed");
    });

    it("refuses a member over the lowest cap", async () => {
      const lavish = VALID.map((entry) =>
        entry.placeId === "p095"
          ? {
              ...entry,
              items: [
                { itemId: "p095-m2", qty: 5, forUserIds: [2] },
                {
                  itemId: "p095-m1",
                  qty: 1,
                  forUserIds: [1],
                },
              ],
            }
          : entry,
      );
      await expectRule(lavish, "over-member-cap");
    });

    it("refuses a gap shorter than the travel time", async () => {
      const rushed = VALID.map((entry) =>
        entry.placeId === "p095"
          ? { ...entry, startsAt: "2026-12-15T04:00:00.000Z" }
          : entry,
      );
      await expectRule(rushed, "travel-time");
    });

    it("refuses an invented place", async () => {
      await expectRule(
        [...VALID, stop("p999", "12:00", "12:30", [both("p999-m1")])],
        "unknown-place",
      );
    });

    it("refuses an invented item", async () => {
      const invented = VALID.map((entry) =>
        entry.placeId === "p003"
          ? { ...entry, items: [both("p003-m99")] }
          : entry,
      );
      await expectRule(invented, "unknown-item");
    });

    it("refuses a schedule without the pinned place", async () => {
      await expectRule(
        VALID.filter(({ placeId }) => placeId !== "p063"),
        "pinned-place-missing",
      );
    });

    it("refuses a schedule with a removed place", async () => {
      await expectRule(
        [...VALID, stop("p054", "12:00", "13:00", [both("p054-m1")])],
        "removed-place",
      );
    });

    it("changes nothing when it refuses", async () => {
      await expectRule([], "empty-day");

      const draft = expectJson(
        await call(OWNER, "GET", `/v2/plans/${planId}`),
        200,
      );
      expect(draft).toMatchObject({ status: "draft", revision: 0 });
      expect(await groupTotal(MEMBER)).toBe(0);
    });
  });

  describe("a changed trip", () => {
    it("refuses a draft built for the old trip", async () => {
      await call(OWNER, "PATCH", "/v1/trips/100", {
        days: [{ ...DAY, endTime: "21:00" }],
      });

      expectProblem(await save(VALID), 409, "stale-context");
    });
  });
});
