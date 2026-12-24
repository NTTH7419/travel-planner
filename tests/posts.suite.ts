// HTTP contract from docs/contract/posts.md for both storage implementations.
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PROBLEM_TYPE_BASE } from "./helpers.js";

const root = "/v1/posts";
const member = "user-1";
const outsider = "user-2";
const business = "user-4";
const admin = "user-5";

export function postsSuite(
  name: string,
  start: () => FastifyInstance | Promise<FastifyInstance>,
) {
  describe(name, () => {
    let app: FastifyInstance;
    beforeEach(async () => {
      app = await start();
    });
    afterEach(() => app?.close());

    function call(
      method: "GET" | "POST" | "PUT" | "DELETE",
      url: string,
      token: string | null,
      payload?: object | string,
    ) {
      return app.inject({
        method,
        url,
        payload,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(payload === undefined
            ? {}
            : { "content-type": "application/json" }),
        },
      });
    }

    function problem(
      response: Awaited<ReturnType<typeof call>>,
      status: number,
      slug: string,
    ) {
      expect(response.statusCode).toBe(status);
      expect(response.headers["content-type"]).toMatch(
        /^application\/problem\+json/,
      );
      expect(response.json().type).toBe(PROBLEM_TYPE_BASE + slug);
    }

    async function create(kind: "moment" | "promotional", token: string) {
      const response = await call("POST", root, token, {
        kind,
        text: "  An afternoon in the city  ",
        approvedAt: "2026-12-24",
        role: "admin",
      });
      expect(response.statusCode).toBe(201);
      return response.json<{ id: number; approvedAt: string | null }>();
    }

    it("checks bearer identity and the server-side role on creation", async () => {
      problem(await call("GET", root, null), 401, "unauthenticated");
      problem(
        await call("POST", root, member, {
          kind: "promotional",
          text: "Paid post",
          role: "business",
        }),
        403,
        "forbidden",
      );
      problem(
        await call("POST", root, business, { kind: "moment", text: "Moment" }),
        403,
        "forbidden",
      );
      problem(
        await call("POST", root, member, { kind: "moment", text: " " }),
        400,
        "validation",
      );
      problem(await call("POST", root, member, "{"), 400, "invalid-json");
      const post = await create("moment", member);
      expect(post).toMatchObject({
        kind: "moment",
        text: "An afternoon in the city",
        approvedAt: null,
        likeCount: 0,
        likedByMe: false,
        commentCount: 0,
      });
      expect((await call("GET", root, outsider)).json().items).toHaveLength(1);
      problem(
        await call("PUT", `${root}/${post.id}/approval`, admin),
        409,
        "post-not-promotional",
      );
    });

    it("keeps pending promotions out of feed totals and every direct route for outsiders", async () => {
      const post = await create("promotional", business);
      const url = `${root}/${post.id}`;
      expect(post.approvedAt).toBeNull();
      expect((await call("GET", root, outsider)).json()).toEqual({
        items: [],
        page: 1,
        pageSize: 20,
        total: 0,
      });
      for (const token of [business, admin]) {
        expect((await call("GET", root, token)).json().items).toHaveLength(1);
        expect((await call("GET", url, token)).statusCode).toBe(200);
      }
      const missing = (await call("GET", `${root}/9999`, outsider)).json();
      const direct = await Promise.all([
        call("GET", `${url}?page=broken`, outsider),
        call("PUT", `${url}/approval`, outsider),
        call("POST", `${url}/comments`, outsider, "{"),
        call("PUT", `${url}/like`, outsider),
        call("DELETE", `${url}/like`, outsider),
      ]);
      for (const response of direct) {
        problem(response, 404, "not-found");
        expect(response.json()).toEqual(missing);
      }
      problem(await call("PUT", `${url}/approval`, business), 403, "forbidden");
      problem(await call("PUT", `${url}/like`, business), 409, "post-pending");
      const approved = await call("PUT", `${url}/approval`, admin);
      expect(approved.statusCode).toBe(200);
      expect(approved.json().approvedAt).toEqual(expect.any(String));
      expect((await call("PUT", `${url}/approval`, admin)).json()).toEqual(
        approved.json(),
      );
      expect((await call("GET", url, outsider)).statusCode).toBe(200);
      expect((await call("GET", root, outsider)).json().total).toBe(1);
    });

    it("records likes once per caller and pages comments and feed independently", async () => {
      const post = await create("moment", member);
      const url = `${root}/${post.id}`;
      await create("moment", member);
      const feed = (
        await call("GET", `${root}?page=2&pageSize=1`, member)
      ).json();
      expect(feed).toMatchObject({ items: [{ id: post.id }], total: 2 });
      const likes = await Promise.all([
        call("PUT", `${url}/like`, member),
        call("PUT", `${url}/like`, member),
      ]);
      expect(likes.map((response) => response.statusCode)).toEqual([204, 204]);
      for (const text of ["  First comment  ", "Second comment"]) {
        expect(
          (await call("POST", `${url}/comments`, outsider, { text }))
            .statusCode,
        ).toBe(201);
      }
      const detail = (await call("GET", `${url}?pageSize=1`, member)).json();
      expect(detail).toMatchObject({
        post: { likeCount: 1, likedByMe: true, commentCount: 2 },
        comments: {
          items: [{ text: "First comment" }],
          page: 1,
          pageSize: 1,
          total: 2,
        },
      });
      expect((await call("GET", url, outsider)).json().post.likedByMe).toBe(
        false,
      );
      for (let i = 0; i < 2; i++) {
        expect((await call("DELETE", `${url}/like`, member)).statusCode).toBe(
          204,
        );
      }
      expect((await call("GET", url, member)).json().post.likeCount).toBe(0);
    });
  });
}
