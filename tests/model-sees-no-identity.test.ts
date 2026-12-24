// R5 of the brief's fixed rules: only places and interests go to a model,
// never a name, an email address, a cap or the budget. A full web flow runs
// through createApp() and app.inject (start a run, confirm, build) with the
// real agent and a fake model that keeps every prompt; then every prompt is
// searched. No network, database or real model.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import { createAgent } from "../src/agent/agent.js";
import type { Clock } from "../src/agent/limits.js";
import { createApp } from "../src/app.js";
import { loadCatalogFiles } from "../src/places/catalog.loader.js";
import { CatalogStore } from "../src/places/catalog.store.js";
import { fileWeather } from "../src/weather/weather.file.js";
import { publishedData } from "./eval-runner.js";
import { cooperative, FakeModel } from "./fake-model.js";

const NOW = "2026-12-14T03:00:00.000Z";
const OWNER = "user-1";
const MEMBER = "user-2";
const DAY = {
  date: "2026-12-15",
  startTime: "09:00",
  endTime: "20:00",
  startPlaceId: "p017",
};

// What the two members of seeded group 1 wrote about themselves, and what
// the seed holds about them: a name, a group name, caps and a total. Names
// look like email addresses too, so an address could not slip by either.
const OWNER_NAME = "Owner Secretname owner.secret@example.com";
const MEMBER_NAME = "Member Hiddenname member.hidden@example.com";
const GROUP_NAME = "PA2 test group";
const OWNER_INTEREST = "lacquer painting";
const MEMBER_INTEREST = "night markets";

// Keys that would carry who a member is or what they may spend.
const IDENTITY_OR_MONEY_KEYS = [
  "userId",
  "userIds",
  "groupId",
  "tripId",
  "email",
  "displayName",
  "cap",
  "capVnd",
  "budget",
  "amountVnd",
  "totalBudgetVnd",
  "totalVnd",
  "perPersonCost",
];
const MEMBER_KEYS = ["alias", "interests", "visitedPlaceIds"];

type Json = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

let app: FastifyInstance;
let model: FakeModel;

function call(
  token: string,
  method: "GET" | "POST" | "PATCH" | "PUT",
  url: string,
  body?: unknown,
): Promise<LightMyRequestResponse> {
  return app.inject({
    method,
    url,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { payload: JSON.stringify(body) }),
  });
}

async function ok(response: Promise<LightMyRequestResponse>, status: number) {
  const answered = await response;
  expect(answered.statusCode, answered.body).toBe(status);
  return answered.json<Json>();
}

function keysOf(value: unknown, into: Set<string> = new Set()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) keysOf(item, into);
  } else if (value !== null && typeof value === "object") {
    for (const [key, inner] of Object.entries(value)) {
      into.add(key);
      keysOf(inner, into);
    }
  }
  return into;
}

// The JSON data of a prompt. A retry appends the problems after it.
function dataOf(userPrompt: string): Json {
  const end = userPrompt.lastIndexOf("}");
  return JSON.parse(userPrompt.slice(0, end + 1)) as Json;
}

beforeEach(async () => {
  const stoppedClock: Clock = { now: () => 0 };
  model = new FakeModel(Array(10).fill(cooperative));
  const agent = createAgent({
    catalog: new CatalogStore(loadCatalogFiles(publishedData)),
    weather: fileWeather(publishedData),
    model,
    clock: stoppedClock,
  });
  app = createApp({ agent, now: () => new Date(NOW) });
  await ok(call(OWNER, "PATCH", "/v1/trips/100", { days: [DAY] }), 200);
  await ok(
    call(OWNER, "PATCH", "/v1/me", {
      displayName: OWNER_NAME,
      interests: [OWNER_INTEREST],
    }),
    200,
  );
  await ok(
    call(MEMBER, "PATCH", "/v1/me", {
      displayName: MEMBER_NAME,
      interests: [MEMBER_INTEREST],
    }),
    200,
  );
});

async function planOnTheWeb() {
  const { proposal } = await ok(call(OWNER, "POST", "/v1/trips/100/runs"), 201);
  const choices = (proposal.places as Json[]).map((place) => ({
    placeId: place.placeId as string,
    selection: "keep",
  }));
  const confirmUrl = `/v1/proposals/${proposal.id}/confirm`;
  await ok(call(OWNER, "POST", confirmUrl, { choices }), 200);
  await ok(call(OWNER, "POST", `/v1/proposals/${proposal.id}/build`), 201);
  return model.requests;
}

describe("what the model is sent, over a whole web run", () => {
  it("keeps both pending and approved community content out of the prompts", async () => {
    const pending = "INTERNAL_PROMOTION_PA5_SENTINEL";
    const approved = "PUBLISHED_PROMOTION_PA5_SENTINEL";
    await ok(
      call("user-4", "POST", "/v1/posts", {
        kind: "promotional",
        text: pending,
      }),
      201,
    );
    const post = await ok(
      call("user-4", "POST", "/v1/posts", {
        kind: "promotional",
        text: approved,
      }),
      201,
    );
    await ok(
      app.inject({
        method: "PUT",
        url: `/v1/posts/${post.id}/approval`,
        headers: { authorization: "Bearer user-5" },
      }),
      200,
    );
    await ok(
      call(OWNER, "POST", `/v1/posts/${post.id}/comments`, {
        text: "POST_COMMENT_PA5_SENTINEL",
      }),
      201,
    );
    const prompts = JSON.stringify(await planOnTheWeb());
    for (const text of [pending, approved, "POST_COMMENT_PA5_SENTINEL"])
      expect(prompts).not.toContain(text);
  });

  it("passes a check-in as a visited ID and keeps the review out of the prompts", async () => {
    await ok(call(OWNER, "PUT", "/v1/me/places/p002/check-in"), 200);
    await ok(
      call(OWNER, "PUT", "/v1/me/places/p002/review", { stars: 4 }),
      200,
    );

    const prompts = await planOnTheWeb();
    const members = dataOf(prompts[0]!.userPrompt).members as Json[];
    expect(members[0]).toEqual({
      alias: "m1",
      interests: [OWNER_INTEREST],
      visitedPlaceIds: ["p001", "p002"],
    });
    for (const { userPrompt } of prompts) {
      const keys = keysOf(dataOf(userPrompt));
      for (const key of ["stars", "myStars", "rating", "review", "checkedInAt"])
        expect(keys.has(key)).toBe(false);
    }
  });

  it("holds the members' interests, so the prompts came from this run", async () => {
    const prompts = await planOnTheWeb();
    expect(prompts.length).toBeGreaterThanOrEqual(2); // scoring and ordering
    const scoring = prompts[0]!.userPrompt;
    expect(scoring).toContain(OWNER_INTEREST);
    expect(scoring).toContain(MEMBER_INTEREST);
  });

  it("never holds a name, an email address or the group's name", async () => {
    const prompts = await planOnTheWeb();
    for (const { systemPrompt, userPrompt } of prompts) {
      for (const text of [systemPrompt, userPrompt]) {
        expect(text).not.toContain("Secretname");
        expect(text).not.toContain("Hiddenname");
        expect(text).not.toContain(GROUP_NAME);
        expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      }
    }
  });

  it("never holds a user id, a cap, a budget or a total", async () => {
    const prompts = await planOnTheWeb();
    for (const { userPrompt } of prompts) {
      const keys = keysOf(dataOf(userPrompt));
      expect(IDENTITY_OR_MONEY_KEYS.filter((key) => keys.has(key))).toEqual([]);
    }
  });

  it("names members by run alias only, with their interests and visits", async () => {
    const prompts = await planOnTheWeb();
    const members = dataOf(prompts[0]!.userPrompt).members as Json[];
    expect(members.map(({ alias }) => alias)).toEqual(["m1", "m2"]);
    for (const member of members) {
      expect(Object.keys(member).sort()).toEqual(MEMBER_KEYS);
    }
  });
});
