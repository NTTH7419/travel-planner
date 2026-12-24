// HTTP cases from docs/contract/your-places.md, shared with the PostgreSQL app.
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PROBLEM_TYPE_BASE } from "./helpers.js";

export function yourPlacesSuite(
  name: string,
  start: () => { app: FastifyInstance } | Promise<{ app: FastifyInstance }>,
) {
  describe(name, () => {
    let app: FastifyInstance;
    beforeEach(async () => {
      ({ app } = await start());
    });
    afterEach(() => app?.close());
    const root = "/v1/me/places";
    const place = `${root}/p001`;

    function request(
      method: "GET" | "PUT" | "PATCH" | "DELETE",
      url: string,
      token: string | null = "user-1",
      payload?: object | string,
    ) {
      return app.inject({
        method,
        url,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(payload === undefined
            ? {}
            : { "content-type": "application/json" }),
        },
        payload,
      });
    }

    function problem(
      response: Awaited<ReturnType<typeof request>>,
      status: number,
      slug: string,
    ) {
      expect(response.statusCode).toBe(status);
      expect(response.headers["content-type"]).toMatch(
        /^application\/problem\+json/,
      );
      expect(response.json().type).toBe(PROBLEM_TYPE_BASE + slug);
    }

    it("keeps bookmarks private and makes add and remove repeatable", async () => {
      const bookmark = `${place}/want-to-go`;
      for (const method of ["PUT", "PUT"] as const)
        expect((await request(method, bookmark)).statusCode).toBe(204);
      const own = (await request("GET", root)).json();
      expect(own.datasetVersionId).toBe(1);
      expect(own.wantToGo).toEqual([
        {
          id: "p001",
          name: "Bảo tàng Chứng tích Chiến tranh",
          lat: 10.7795,
          lon: 106.692,
        },
      ]);
      expect(own.checkIns).toEqual([]);
      expect((await request("GET", root, "user-2")).json().wantToGo).toEqual(
        [],
      );
      for (const method of ["DELETE", "DELETE"] as const)
        expect((await request(method, bookmark)).statusCode).toBe(204);
      expect((await request("GET", root)).json().wantToGo).toEqual([]);
    });

    it("requires the caller's own check-in even after a declared profile visit", async () => {
      const review = `${place}/review`;
      expect(
        (
          await request("PATCH", "/v1/me", "user-1", {
            visitedPlaceIds: ["p001"],
          })
        ).statusCode,
      ).toBe(200);
      problem(
        await request("PUT", review, "user-1", { stars: 5 }),
        409,
        "check-in-required",
      );
      expect(
        (await request("PUT", `${place}/check-in`, "user-2")).statusCode,
      ).toBe(200);
      problem(
        await request("PUT", review, "user-1", { stars: 5, userId: 2 }),
        409,
        "check-in-required",
      );
      expect((await request("GET", place)).json()).toMatchObject({
        wantToGo: false,
        checkedInAt: null,
        myStars: null,
        rating: { count: 0, averageStars: null },
      });
    });

    it("adds map coordinates and profile visits, then replaces an earlier rating", async () => {
      const checkIn = `${root}/p002/check-in`;
      const [first, retry] = await Promise.all([
        request("PUT", checkIn),
        request("PUT", checkIn),
      ]);
      expect(first.statusCode).toBe(200);
      const { checkedInAt } = first.json();
      expect(new Date(checkedInAt).toISOString()).toBe(checkedInAt);
      expect(retry.json()).toEqual({ checkedInAt });
      expect((await request("GET", root)).json().checkIns).toEqual([
        {
          id: "p002",
          name: expect.any(String),
          lat: expect.any(Number),
          lon: expect.any(Number),
          checkedInAt,
        },
      ]);
      const profile = (
        await request("PATCH", "/v1/me", "user-1", { visitedPlaceIds: [] })
      ).json();
      expect(profile.visitedPlaceIds).toEqual(["p002"]);

      const review = `${root}/p002/review`;
      for (const stars of [5, 3]) {
        const response = await request("PUT", review, "user-1", { stars });
        expect(response.statusCode).toBe(200);
        expect(response.json()).toEqual({ stars });
      }
      expect((await request("PUT", checkIn, "user-2")).statusCode).toBe(200);
      expect(
        (await request("PUT", review, "user-2", { stars: 4 })).statusCode,
      ).toBe(200);
      expect((await request("GET", `${root}/p002`)).json()).toEqual({
        datasetVersionId: 1,
        wantToGo: false,
        checkedInAt,
        myStars: 3,
        rating: { count: 2, averageStars: 3.5 },
      });
      expect((await request("GET", "/v1/me")).json()).toEqual(profile);
      expect((await request("GET", root, "user-3")).json().checkIns).toEqual(
        [],
      );
    });

    it("authenticates first and refuses bad IDs, JSON and ratings", async () => {
      problem(await request("GET", root, null), 401, "unauthenticated");
      problem(
        await request("PUT", `${place}/review`, null, "{"),
        401,
        "unauthenticated",
      );
      problem(await request("PUT", `${root}/P001/check-in`), 404, "not-found");
      problem(
        await request("GET", `${place}?datasetVersionId=invalid`),
        400,
        "validation",
      );
      problem(
        await request("GET", `${place}?datasetVersionId=999`),
        404,
        "not-found",
      );
      problem(
        await request("PUT", `${place}/review`, "user-1", "{"),
        400,
        "invalid-json",
      );
      for (const rating of [
        {},
        { stars: "5" },
        { stars: 0 },
        { stars: 6 },
        { stars: 1.5 },
      ]) {
        const response = await request(
          "PUT",
          `${place}/review`,
          "user-1",
          rating,
        );
        problem(response, 400, "validation");
        expect(response.json().errors).toEqual([
          expect.objectContaining({ pointer: "/stars" }),
        ]);
      }
    });
  });
}
