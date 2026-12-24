// HTTP contract from docs/contract/companions.md for both storages.
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ModelClient } from "../src/agent/model.js";
import { FakeModel, type FakeAnswer } from "./fake-model.js";
import { PROBLEM_TYPE_BASE } from "./helpers.js";

const root = "/v1/companions";
const GOOD = JSON.stringify({ score: 80, reason: "Both like history." });

export function companionsSuite(
  name: string,
  start: (model: ModelClient) => FastifyInstance | Promise<FastifyInstance>,
) {
  describe(name, () => {
    let app: FastifyInstance;
    let model: FakeModel;

    async function restart(answers: FakeAnswer[]) {
      await app?.close();
      model = new FakeModel(answers);
      app = await start(model);
      await setProfile(1, "Alice alice@example.com", ["history", "Cafe"]);
      await setProfile(2, "Bob bob@example.com", ["cafe", "food"]);
      await setProfile(3, "Carol", []);
    }
    beforeEach(() => restart([GOOD, GOOD]));
    afterEach(() => app?.close());

    function call(
      method: "GET" | "POST" | "PUT" | "DELETE" | "PATCH",
      url: string,
      user: number | null,
      payload?: object | string,
    ) {
      const headers: Record<string, string> = {};
      if (user !== null) headers.authorization = `Bearer user-${user}`;
      if (payload !== undefined) headers["content-type"] = "application/json";
      return app.inject({ method, url, payload, headers });
    }

    type Answer = Awaited<ReturnType<typeof call>>;

    function problem(response: Answer, status: number, slug: string) {
      expect(response.statusCode).toBe(status);
      const contentType = response.headers["content-type"];
      expect(contentType).toMatch(/^application\/problem\+json/);
      expect(response.json().type).toBe(PROBLEM_TYPE_BASE + slug);
    }

    async function setProfile(
      user: number,
      displayName: string,
      interests: string[],
    ) {
      const change = { displayName, interests };
      const response = await call("PATCH", "/v1/me", user, change);
      expect(response.statusCode).toBe(200);
    }

    async function optIn(...users: number[]) {
      for (const user of users) {
        const response = await call("PUT", `${root}/me`, user);
        expect(response.statusCode).toBe(204);
      }
    }

    async function seenBy(user: number): Promise<number[]> {
      const response = await call("GET", root, user);
      expect(response.statusCode).toBe(200);
      const { items, total } = response.json<{
        items: { id: number }[];
        total: number;
      }>();
      expect(total).toBe(items.length);
      return items.map(({ id }) => id);
    }

    it("needs a signed-in caller on every route", async () => {
      problem(await call("GET", root, null), 401, "unauthenticated");
      problem(await call("PUT", `${root}/me`, null), 401, "unauthenticated");
      problem(
        await call("PUT", `${root}/2/match`, null),
        401,
        "unauthenticated",
      );
      problem(
        await call("GET", `${root}/reports`, null),
        401,
        "unauthenticated",
      );
    });

    it("shows opted-in people only to others who opted in", async () => {
      await optIn(2, 2);
      const outside = await call("GET", root, 1);
      expect(outside.json()).toMatchObject({ optedIn: false, items: [] });
      expect(await seenBy(2)).toEqual([]);

      await optIn(1);
      expect(await seenBy(1)).toEqual([2]);
      expect(await seenBy(2)).toEqual([1]);

      expect((await call("DELETE", `${root}/me`, 2)).statusCode).toBe(204);
      expect((await call("DELETE", `${root}/me`, 2)).statusCode).toBe(204);
      expect(await seenBy(1)).toEqual([]);
      expect(await seenBy(2)).toEqual([]);
    });

    it("pages the list", async () => {
      await optIn(1, 2, 3);
      const url = `${root}?page=2&pageSize=1`;
      const second = (await call("GET", url, 1)).json();
      expect(second).toMatchObject({ page: 2, pageSize: 1, total: 2 });
      expect(second.items[0].id).toBe(3);
      problem(await call("GET", `${root}?page=0`, 1), 400, "validation");
    });

    it("scores a pair once, for both, from interests only", async () => {
      await optIn(1, 2);
      const before = (await call("GET", root, 1)).json().items[0];
      expect(before).toMatchObject({
        id: 2,
        interests: ["cafe", "food"],
        sharedInterests: ["Cafe"],
        match: { status: "unscored" },
      });

      const scored = await call("PUT", `${root}/2/match`, 1);
      expect(scored.statusCode).toBe(200);
      expect(scored.json().match).toMatchObject({
        status: "scored",
        score: 80,
        reason: "Both like history.",
      });
      const again = await call("PUT", `${root}/1/match`, 2);
      expect(again.json().match).toEqual(scored.json().match);
      const listed = (await call("GET", root, 2)).json().items[0];
      expect(listed.match).toEqual(scored.json().match);

      expect(model.requests).toHaveLength(1);
      const sent = JSON.parse(model.requests[0]!.userPrompt);
      expect(sent).toEqual({
        first: ["history", "Cafe"],
        second: ["cafe", "food"],
      });
      const wholePrompt = JSON.stringify(model.requests[0]);
      expect(wholePrompt).not.toMatch(/Alice|Bob|example\.com|userId/);
    });

    it("asks again after either person's interests change", async () => {
      await optIn(1, 2);
      await call("PUT", `${root}/2/match`, 1);
      await setProfile(2, "Bob", ["museums"]);
      const listed = (await call("GET", root, 1)).json().items[0];
      expect(listed.match).toEqual({ status: "unscored" });
      const scored = await call("PUT", `${root}/2/match`, 1);
      expect(scored.statusCode).toBe(200);
      expect(model.requests).toHaveLength(2);
    });

    it("asks no model when one of the two has no interests", async () => {
      await optIn(1, 3);
      const listed = (await call("GET", root, 1)).json().items[0];
      expect(listed.match).toEqual({ status: "no-interests" });
      problem(
        await call("PUT", `${root}/3/match`, 1),
        409,
        "interests-required",
      );
      expect(model.requests).toHaveLength(0);
    });

    it.each<[string, FakeAnswer]>([
      ["the model fails", new Error("rate limited by the provider (429)")],
      ["the answer is not JSON", "I think 80"],
      ["the score is out of range", '{"score":101,"reason":"Too good."}'],
      ["the score is not whole", '{"score":7.5,"reason":"Half."}'],
      ["the reason is empty", '{"score":80,"reason":"  "}'],
      [
        "the reason is too long",
        JSON.stringify({ score: 80, reason: "a".repeat(201) }),
      ],
      ["there is another field", '{"score":80,"reason":"Ok.","userId":2}'],
    ])("keeps the person without a score when %s", async (_case, answer) => {
      await restart([answer, GOOD]);
      await optIn(1, 2);
      problem(
        await call("PUT", `${root}/2/match`, 1),
        503,
        "model-unavailable",
      );
      const listed = (await call("GET", root, 1)).json().items[0];
      expect(listed).toMatchObject({
        id: 2,
        sharedInterests: ["Cafe"],
        match: { status: "unscored" },
      });
      const retried = await call("PUT", `${root}/2/match`, 1);
      expect(retried.json().match.score).toBe(80);
    });

    it("stops one person after 20 model calls, failed ones included", async () => {
      const failures = Array.from({ length: 21 }, () => new Error("down"));
      await restart(failures);
      await optIn(1, 2);
      for (let call_ = 1; call_ <= 20; call_ += 1) {
        const failed = await call("PUT", `${root}/2/match`, 1);
        problem(failed, 503, "model-unavailable");
      }
      const refused = await call("PUT", `${root}/2/match`, 1);
      problem(refused, 429, "match-quota-exceeded");
      expect(model.requests).toHaveLength(20);
      const other = await call("PUT", `${root}/1/match`, 2);
      problem(other, 503, "model-unavailable");
    });

    it("holds the limit when requests arrive together", async () => {
      await restart(Array.from({ length: 25 }, () => new Error("down")));
      await optIn(1, 2);
      const calls = Array.from({ length: 25 }, () =>
        call("PUT", `${root}/2/match`, 1),
      );
      const answers = await Promise.all(calls);
      const refused = answers.filter(({ statusCode }) => statusCode === 429);
      expect(refused).toHaveLength(5);
      expect(model.requests).toHaveLength(20);
    });

    it("counts match scores in the dashboard's model use", async () => {
      await restart([GOOD, "not JSON", new Error("429")]);
      await optIn(1, 2);
      for (const interest of ["art", "tea", "jazz"]) {
        await setProfile(2, "Bob", [interest]);
        await call("PUT", `${root}/2/match`, 1);
      }
      const { model: use } = (await call("GET", "/v1/ops/dashboard", 1)).json();
      expect(use).toMatchObject({
        calls: 3,
        errors: 1,
        refusedAnswers: 1,
        requestsLastDay: 3,
      });
    });

    it("answers the same 404 for everyone the caller cannot see", async () => {
      await optIn(1, 2);
      await call("PUT", `${root}/1/block`, 2);
      const missing = await call("PUT", `${root}/999/match`, 1);
      problem(missing, 404, "not-found");
      const report = { reason: "Spam" };
      const hidden = [
        await call("PUT", `${root}/2/match`, 1), // blocked the caller
        await call("PUT", `${root}/3/match`, 1), // never opted in
        await call("PUT", `${root}/1/match`, 1), // the caller
        await call("PUT", `${root}/abc/match`, 1),
        await call("PUT", `${root}/2/block`, 1),
        await call("POST", `${root}/2/reports`, 1, report),
        await call("POST", `${root}/2/reports`, 1, "{"),
        await call("PUT", `${root}/1/match`, 3), // the caller is not in
      ];
      for (const response of hidden) {
        problem(response, 404, "not-found");
        expect(response.json()).toEqual(missing.json());
      }
      expect(model.requests).toHaveLength(0);
    });

    it("hides both people after a block, until the blocker undoes it", async () => {
      await optIn(1, 2, 3);
      expect((await call("PUT", `${root}/2/block`, 1)).statusCode).toBe(204);
      expect(await seenBy(1)).toEqual([3]);
      expect(await seenBy(2)).toEqual([3]);

      const mine = (await call("GET", `${root}/blocks`, 1)).json();
      expect(mine.items.map(({ id }: { id: number }) => id)).toEqual([2]);
      const theirs = (await call("GET", `${root}/blocks`, 2)).json();
      expect(theirs).toEqual({ items: [] });

      // The blocked person cannot undo it.
      expect((await call("DELETE", `${root}/1/block`, 2)).statusCode).toBe(204);
      expect(await seenBy(2)).toEqual([3]);
      expect((await call("DELETE", `${root}/2/block`, 1)).statusCode).toBe(204);
      expect(await seenBy(2)).toEqual([1, 3]);
    });

    it("sends reports to admins only", async () => {
      await optIn(1, 2);
      const url = `${root}/2/reports`;
      const sent = await call("POST", url, 1, { reason: "  Rude name  " });
      expect(sent.statusCode).toBe(201);
      problem(await call("POST", url, 1, { reason: " " }), 400, "validation");
      problem(await call("POST", url, 1, "{"), 400, "invalid-json");

      problem(await call("GET", `${root}/reports`, 1), 403, "forbidden");
      problem(await call("GET", `${root}/reports`, 4), 403, "forbidden");
      const read = await call("GET", `${root}/reports`, 5);
      expect(read.json()).toMatchObject({
        total: 1,
        items: [
          {
            id: sent.json().id,
            reporter: { id: 1 },
            reported: { id: 2, displayName: "Bob bob@example.com" },
            reason: "Rude name",
            createdAt: sent.json().createdAt,
          },
        ],
      });
    });
  });
}
