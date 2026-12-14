// Behaviour of profiles, groups and trips, written from docs/contract/
// profile.md, groups.md and trips.md. It runs against the in-memory app and
// against PostgreSQL, so both stores must behave the same.

import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { beforeEach, describe, expect, it } from "vitest";
import { PROBLEM_TYPE_BASE } from "./helpers.js";

export interface TestApp {
  app: FastifyInstance;
  // Moves the clock every timestamp and expiry comes from.
  setNow(now: string): void;
}

export const ORIGIN = "https://travel-planner.example";
const NOW = "2026-12-14T03:00:00.000Z";

const OWNER = "user-1";
const MEMBER = "user-2";
const OUTSIDER = "user-3";

type Json = Record<string, never> & { [key: string]: unknown };

export function accountsSuite(name: string, start: () => Promise<TestApp>) {
  describe(name, () => {
    let test: TestApp;

    beforeEach(async () => {
      test = await start();
      test.setNow(NOW);
    });

    async function call(
      token: string | null,
      method: "GET" | "POST" | "PATCH" | "DELETE",
      url: string,
      body?: unknown,
    ): Promise<LightMyRequestResponse> {
      return test.app.inject({
        method,
        url,
        headers: {
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined
          ? {}
          : {
              payload: typeof body === "string" ? body : JSON.stringify(body),
            }),
      });
    }

    function expectProblem(
      response: LightMyRequestResponse,
      status: number,
      slug: string,
      pointers?: string[],
    ) {
      expect(response.headers["content-type"]).toContain(
        "application/problem+json",
      );
      const problem = response.json();
      expect([response.statusCode, problem.type]).toEqual([
        status,
        PROBLEM_TYPE_BASE + slug,
      ]);
      if (pointers)
        expect(
          problem.errors.map((error: { pointer: string }) => error.pointer),
        ).toEqual(pointers);
      else expect(problem.errors).toBeUndefined();
      return problem;
    }

    async function idOf(token: string): Promise<number> {
      return (await call(token, "GET", "/v1/me")).json().id;
    }

    async function newGroup(name = "Weekend", totalBudgetVnd = 2_000_000) {
      const response = await call(OWNER, "POST", "/v1/groups", {
        name,
        totalBudgetVnd,
      });
      expect(response.statusCode).toBe(201);
      return response.json();
    }

    async function newInvite(groupId: number) {
      const response = await call(
        OWNER,
        "POST",
        `/v1/groups/${groupId}/invites`,
        {},
      );
      expect(response.statusCode).toBe(201);
      return response.json();
    }

    async function groupWithMember() {
      const group = await newGroup();
      const { token } = await newInvite(group.id);
      const joined = await call(MEMBER, "POST", "/v1/groups/join", { token });
      expect(joined.statusCode).toBe(201);
      return joined.json();
    }

    const day = {
      date: "2026-12-17",
      startTime: "13:00",
      endTime: "22:00",
      startPlaceId: "p099",
    };
    const personal = {
      budget: { mode: "individual", amountVnd: 350_000 },
      days: [day],
    };

    it.each([
      ["GET", "/v1/me"],
      ["PATCH", "/v1/me"],
      ["POST", "/v1/groups"],
      ["GET", "/v1/groups"],
      ["GET", "/v1/groups/1"],
      ["PATCH", "/v1/groups/1/members/1/cap"],
      ["POST", "/v1/groups/1/invites"],
      ["DELETE", "/v1/groups/1/invites/1"],
      ["POST", "/v1/groups/join"],
      ["POST", "/v1/trips"],
      ["GET", "/v1/trips"],
      ["GET", "/v1/trips/1"],
      ["PATCH", "/v1/trips/1"],
      ["GET", "/v1/groups/1/trips"],
    ] as const)(
      "%s %s needs a valid token before anything else",
      async (method, url) => {
        for (const token of [null, "nobody"]) {
          const response = await call(
            token,
            method,
            url,
            method === "GET" || method === "DELETE" ? undefined : "{broken",
          );
          expectProblem(response, 401, "unauthenticated");
          expect(response.headers["www-authenticate"]).toBe("Bearer");
        }
      },
    );

    describe("profile", () => {
      it("replaces the lists that were sent and keeps the rest", async () => {
        const first = await call(OWNER, "PATCH", "/v1/me", {
          displayName: "  An  ",
          interests: [" history ", "street food"],
          visitedPlaceIds: ["p099", "p001"],
          id: 999,
        });
        expect(first.statusCode).toBe(200);
        expect(first.json()).toEqual({
          id: await idOf(OWNER),
          displayName: "An",
          interests: ["history", "street food"],
          visitedPlaceIds: ["p099", "p001"],
        });

        const second = await call(OWNER, "PATCH", "/v1/me", { interests: [] });
        expect(second.json()).toEqual({ ...first.json(), interests: [] });
        expect((await call(OWNER, "GET", "/v1/me")).json()).toEqual(
          second.json(),
        );
      });

      it("reports every invalid field and stores nothing", async () => {
        const before = (await call(OWNER, "GET", "/v1/me")).json();
        const response = await call(OWNER, "PATCH", "/v1/me", {
          displayName: " ",
          interests: ["art", " art ", "x".repeat(101), "a\u0000b", 5],
          visitedPlaceIds: ["p001", "p001", "p1", 1, "p002 "],
        });
        expectProblem(response, 400, "validation", [
          "/displayName",
          "/interests/1",
          "/interests/2",
          "/interests/3",
          "/interests/4",
          "/visitedPlaceIds/1",
          "/visitedPlaceIds/2",
          "/visitedPlaceIds/3",
          "/visitedPlaceIds/4",
        ]);
        expect((await call(OWNER, "GET", "/v1/me")).json()).toEqual(before);
      });

      it("refuses bad JSON, a non-object and an empty change", async () => {
        const send = (body: unknown) => call(OWNER, "PATCH", "/v1/me", body);
        expectProblem(await send("{"), 400, "invalid-json");
        expectProblem(await send([]), 400, "validation", [""]);
        expectProblem(await send({ other: 1 }), 400, "validation", [""]);
        expectProblem(
          await send({
            interests: Array.from({ length: 21 }, (_, i) => `${i}`),
          }),
          400,
          "validation",
          ["/interests"],
        );
      });

      it("never returns an email address", async () => {
        const profile = (await call(OWNER, "GET", "/v1/me")).json();
        expect(Object.keys(profile).sort()).toEqual([
          "displayName",
          "id",
          "interests",
          "visitedPlaceIds",
        ]);
      });
    });

    describe("groups", () => {
      it("starts with its owner as the only member, without a cap", async () => {
        const response = await call(OWNER, "POST", "/v1/groups", {
          name: "  Weekend  ",
          totalBudgetVnd: 0,
          ownerId: 999,
          members: [{ userId: 999, capVnd: 1 }],
        });
        const group = response.json();
        const ownerId = await idOf(OWNER);
        expect(response.statusCode).toBe(201);
        expect(response.headers.location).toBe(`/v1/groups/${group.id}`);
        expect(group).toEqual({
          id: expect.any(Number),
          name: "Weekend",
          ownerId,
          totalBudgetVnd: 0,
          memberCount: 1,
          myCapVnd: null,
          lowestCapVnd: null,
          revision: 1,
          createdAt: NOW,
          members: [
            {
              userId: ownerId,
              displayName: expect.any(String),
              role: "owner",
              capVnd: null,
              joinedAt: NOW,
            },
          ],
          invites: [],
        });
      });

      it("reports every invalid field", async () => {
        const send = (body: unknown) => call(OWNER, "POST", "/v1/groups", body);
        expectProblem(await send({}), 400, "validation", [
          "/name",
          "/totalBudgetVnd",
        ]);
        for (const totalBudgetVnd of [-1, 1.5, "5", null, 2 ** 53])
          expectProblem(
            await send({ name: "A", totalBudgetVnd }),
            400,
            "validation",
            ["/totalBudgetVnd"],
          );
      });

      it("stores the largest amount exactly", async () => {
        const group = await newGroup("Rich", Number.MAX_SAFE_INTEGER);
        expect(group.totalBudgetVnd).toBe(Number.MAX_SAFE_INTEGER);
      });

      it("answers an outsider exactly like a missing group", async () => {
        const group = await newGroup();
        const groupPath = `/v1/groups/${group.id}`;
        for (const [method, suffix, body] of [
          ["GET", "", undefined],
          ["PATCH", "", "{broken"],
          ["PATCH", `/members/${group.ownerId}/cap`, "{broken"],
          ["POST", "/invites", "{broken"],
          ["DELETE", "/invites/1", undefined],
          ["GET", "/trips", undefined],
        ] as const) {
          const hidden = expectProblem(
            await call(OUTSIDER, method, groupPath + suffix, body),
            404,
            "not-found",
          );
          for (const id of ["2147483647", "2147483648", "01", "abc"])
            expect(
              expectProblem(
                await call(OUTSIDER, method, `/v1/groups/${id}${suffix}`, body),
                404,
                "not-found",
              ),
            ).toEqual(hidden);
        }
      });

      it("lets members set only their own cap", async () => {
        const group = await groupWithMember();
        const ownerId = await idOf(OWNER);
        const memberId = await idOf(MEMBER);
        const cap = (token: string, userId: number | string, body: unknown) =>
          call(
            token,
            "PATCH",
            `/v1/groups/${group.id}/members/${userId}/cap`,
            body,
          );

        const own = await cap(MEMBER, memberId, { capVnd: 300_000 });
        expect(own.statusCode).toBe(200);
        expect(own.json()).toMatchObject({
          myCapVnd: 300_000,
          lowestCapVnd: 300_000,
          revision: group.revision + 1,
        });

        // Not even the owner may change it, and the body is never inspected.
        for (const body of [{ capVnd: 1 }, "{broken"]) {
          expectProblem(await cap(OWNER, memberId, body), 403, "forbidden");
          expectProblem(await cap(MEMBER, ownerId, body), 403, "forbidden");
        }
        for (const userId of [2147483647, "m1", "0"])
          expectProblem(await cap(OWNER, userId, {}), 404, "not-found");

        const read = (
          await call(OWNER, "GET", `/v1/groups/${group.id}`)
        ).json();
        expect(read).toMatchObject({ myCapVnd: null, lowestCapVnd: 300_000 });
      });

      it("tells a cap of zero from no cap, and ignores an equal cap", async () => {
        const group = await newGroup();
        const cap = async (capVnd: unknown) =>
          call(
            OWNER,
            "PATCH",
            `/v1/groups/${group.id}/members/${group.ownerId}/cap`,
            { capVnd },
          );
        expect((await cap(null)).json().revision).toBe(1);
        expect((await cap(0)).json()).toMatchObject({
          myCapVnd: 0,
          lowestCapVnd: 0,
          revision: 2,
        });
        expect((await cap(0)).json().revision).toBe(2);
        expect((await cap(null)).json()).toMatchObject({
          lowestCapVnd: null,
          revision: 3,
        });
        for (const bad of [undefined, -1, "1", 0.5])
          expectProblem(await cap(bad), 400, "validation", ["/capVnd"]);
      });

      it("lets only the owner change the name and total", async () => {
        const group = await groupWithMember();
        const patch = (token: string, body: unknown) =>
          call(token, "PATCH", `/v1/groups/${group.id}`, body);

        expectProblem(await patch(MEMBER, "{broken"), 403, "forbidden");
        expectProblem(await patch(OWNER, { x: 1 }), 400, "validation", [""]);
        expectProblem(await patch(OWNER, { name: null }), 400, "validation", [
          "/name",
        ]);

        const same = await patch(OWNER, { name: ` ${group.name} ` });
        expect(same.json().revision).toBe(group.revision);
        const changed = await patch(OWNER, { totalBudgetVnd: 5 });
        expect(changed.json()).toMatchObject({
          name: group.name,
          totalBudgetVnd: 5,
          revision: group.revision + 1,
        });
      });

      it("lists only the caller's groups, page by page", async () => {
        const before = (await call(OWNER, "GET", "/v1/groups")).json().total;
        const first = await newGroup("First");
        const second = await newGroup("Second");
        const page = await call(
          OWNER,
          "GET",
          `/v1/groups?page=${before + 2}&pageSize=1&other=x`,
        );
        expect(page.json()).toMatchObject({
          page: before + 2,
          pageSize: 1,
          total: before + 2,
        });
        expect(page.json().items.map((item: Json) => item.id)).toEqual([
          second.id,
        ]);
        expect(page.json().items[0]).not.toHaveProperty("members");
        expect(first.id).toBeLessThan(second.id);

        const none = await call(OUTSIDER, "GET", "/v1/groups");
        expect(none.json()).toEqual({
          items: [],
          page: 1,
          pageSize: 20,
          total: 0,
        });
        expectProblem(
          await call(OWNER, "GET", "/v1/groups?page=0&pageSize=51"),
          400,
          "validation",
          ["/query/page", "/query/pageSize"],
        );
        for (const query of ["page=", "page=1&page=2", "page=01"])
          expectProblem(
            await call(OWNER, "GET", `/v1/groups?${query}`),
            400,
            "validation",
            ["/query/page"],
          );
      });
    });

    describe("invitations", () => {
      it("gives the link once and never shows the token again", async () => {
        const group = await newGroup();
        const response = await call(
          OWNER,
          "POST",
          `/v1/groups/${group.id}/invites`,
          { expiresAt: "2099-01-01T00:00:00.000Z", token: "chosen" },
        );
        const invite = response.json();
        expect(response.headers["cache-control"]).toBe("no-store");
        expect(invite).toEqual({
          id: expect.any(Number),
          groupId: group.id,
          createdBy: group.ownerId,
          createdAt: NOW,
          expiresAt: "2026-12-21T03:00:00.000Z",
          revokedAt: null,
          status: "active",
          token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
          inviteUrl: `${ORIGIN}/join#token=${invite.token}`,
        });

        const read = await call(OWNER, "GET", `/v1/groups/${group.id}`);
        expect(read.json().invites).toHaveLength(1);
        expect(read.body).not.toContain(invite.token);
        expect(read.body.toLowerCase()).not.toContain("hash");
      });

      it("works for several accounts, and joining twice changes nothing", async () => {
        const group = await newGroup();
        const { token } = await newInvite(group.id);
        const join = (who: string) =>
          call(who, "POST", "/v1/groups/join", {
            token,
            capVnd: 5,
            role: "owner",
          });

        const first = await join(MEMBER);
        expect(first.statusCode).toBe(201);
        expect(first.headers.location).toBe(`/v1/groups/${group.id}`);
        expect(first.json()).toMatchObject({
          memberCount: 2,
          myCapVnd: null,
          revision: 2,
          ownerId: group.ownerId,
        });
        const again = await join(MEMBER);
        expect(again.statusCode).toBe(200);
        expect(again.json()).toEqual(first.json());
        expect((await join(OUTSIDER)).json().memberCount).toBe(3);
      });

      it("adds a member once when two requests join together", async () => {
        const group = await newGroup();
        const { token } = await newInvite(group.id);
        const join = () => call(MEMBER, "POST", "/v1/groups/join", { token });
        const statuses = (await Promise.all([join(), join(), join()])).map(
          (response) => response.statusCode,
        );
        expect(statuses.sort()).toEqual([200, 200, 201]);
        const read = await call(OWNER, "GET", `/v1/groups/${group.id}`);
        expect(read.json()).toMatchObject({ memberCount: 2, revision: 2 });
      });

      it("expires exactly seven days after creation", async () => {
        const group = await newGroup();
        const { token } = await newInvite(group.id);
        const join = () => call(MEMBER, "POST", "/v1/groups/join", { token });

        test.setNow("2026-12-21T03:00:00.000Z");
        const expired = expectProblem(await join(), 404, "not-found");
        const read = await call(OWNER, "GET", `/v1/groups/${group.id}`);
        expect(read.json().invites[0].status).toBe("expired");
        expect(
          expectProblem(
            await call(MEMBER, "POST", "/v1/groups/join", {
              token: "A".repeat(43),
            }),
            404,
            "not-found",
          ),
        ).toEqual(expired);

        test.setNow("2026-12-21T02:59:59.999Z");
        expect((await join()).statusCode).toBe(201);
      });

      it("stops working once revoked, and keeps the members", async () => {
        const group = await newGroup();
        const { id, token } = await newInvite(group.id);
        await call(MEMBER, "POST", "/v1/groups/join", { token });
        const path = `/v1/groups/${group.id}/invites/${id}`;

        expectProblem(await call(MEMBER, "DELETE", path), 403, "forbidden");
        const first = await call(OWNER, "DELETE", path);
        expect([first.statusCode, first.body]).toEqual([204, ""]);
        test.setNow("2026-12-15T03:00:00.000Z");
        expect((await call(OWNER, "DELETE", path)).statusCode).toBe(204);

        for (const who of [MEMBER, OUTSIDER])
          expectProblem(
            await call(who, "POST", "/v1/groups/join", { token }),
            404,
            "not-found",
          );
        const read = (
          await call(OWNER, "GET", `/v1/groups/${group.id}`)
        ).json();
        expect(read).toMatchObject({ memberCount: 2, revision: 2 });
        expect(read.invites[0]).toMatchObject({
          status: "revoked",
          revokedAt: NOW,
        });
      });

      it("belongs to one group and one owner", async () => {
        const group = await groupWithMember();
        const other = await newGroup("Other");
        const { id } = await newInvite(other.id);
        expectProblem(
          await call(OWNER, "DELETE", `/v1/groups/${group.id}/invites/${id}`),
          404,
          "not-found",
        );
        expectProblem(
          await call(MEMBER, "POST", `/v1/groups/${group.id}/invites`, {}),
          403,
          "forbidden",
        );
        expectProblem(
          await call(OWNER, "POST", `/v1/groups/${group.id}/invites`, []),
          400,
          "validation",
          [""],
        );
      });

      it.each([
        undefined,
        5,
        "",
        "A".repeat(42),
        "A".repeat(44),
        "=".repeat(43),
      ])("refuses the malformed token %s", async (token) => {
        expectProblem(
          await call(OWNER, "POST", "/v1/groups/join", { token }),
          400,
          "validation",
          ["/token"],
        );
      });
    });

    describe("trips", () => {
      it("creates a personal trip that only its creator sees", async () => {
        const response = await call(OWNER, "POST", "/v1/trips", {
          ...personal,
          ownerId: 999,
          revision: 9,
        });
        const trip = response.json();
        expect(response.statusCode).toBe(201);
        expect(response.headers.location).toBe(`/v1/trips/${trip.id}`);
        expect(trip).toEqual({
          id: expect.any(Number),
          ownerId: await idOf(OWNER),
          groupId: null,
          datasetVersionId: 1,
          budget: { mode: "individual", amountVnd: 350_000 },
          timeZone: "Asia/Ho_Chi_Minh",
          startsOn: "2026-12-17",
          endsOn: "2026-12-17",
          dayCount: 1,
          revision: 1,
          createdAt: NOW,
          updatedAt: NOW,
          days: [
            {
              ...day,
              startsAt: "2026-12-17T06:00:00.000Z",
              endsAt: "2026-12-17T15:00:00.000Z",
            },
          ],
        });
        const path = `/v1/trips/${trip.id}`;
        expect((await call(OWNER, "GET", path)).json()).toEqual(trip);

        const hidden = expectProblem(
          await call(MEMBER, "GET", path),
          404,
          "not-found",
        );
        for (const id of ["2147483647", "0", "m1"])
          expect(
            expectProblem(
              await call(MEMBER, "GET", `/v1/trips/${id}`),
              404,
              "not-found",
            ),
          ).toEqual(hidden);
        expectProblem(await call(MEMBER, "PATCH", path, "{"), 404, "not-found");
      });

      it("lets only the group's owner create a group trip, and every member read it", async () => {
        const group = await groupWithMember();
        const body = {
          budget: { mode: "group" },
          groupId: group.id,
          days: [day],
        };
        expectProblem(
          await call(MEMBER, "POST", "/v1/trips", body),
          403,
          "forbidden",
        );
        expectProblem(
          await call(OUTSIDER, "POST", "/v1/trips", body),
          404,
          "not-found",
        );
        const created = await call(OWNER, "POST", "/v1/trips", body);
        expect(created.statusCode).toBe(201);
        const trip = created.json();
        expect(trip.budget).toEqual({ mode: "group" });

        const path = `/v1/trips/${trip.id}`;
        expect((await call(MEMBER, "GET", path)).json()).toEqual(trip);
        expectProblem(await call(MEMBER, "PATCH", path, "{"), 403, "forbidden");
        expectProblem(await call(OUTSIDER, "GET", path), 404, "not-found");

        const listed = await call(
          MEMBER,
          "GET",
          `/v1/groups/${group.id}/trips`,
        );
        expect(listed.json().items.map((item: Json) => item.id)).toEqual([
          trip.id,
        ]);
        expect(listed.json().items[0]).not.toHaveProperty("days");
        const own = (await call(OWNER, "GET", "/v1/trips?pageSize=50")).json();
        expect(own.items.map((item: Json) => item.id)).not.toContain(trip.id);
      });

      it("checks the conditional fields", async () => {
        const send = (change: object) =>
          call(OWNER, "POST", "/v1/trips", { ...personal, ...change });
        const cases: [object, string[]][] = [
          [{ budget: undefined, days: undefined }, ["/budget", "/days"]],
          [{ budget: { mode: "other" } }, ["/budget/mode"]],
          [{ budget: { mode: "individual" } }, ["/budget/amountVnd"]],
          [{ groupId: 1 }, ["/groupId"]],
          [{ budget: { mode: "group" } }, ["/groupId"]],
          [
            { budget: { mode: "group", amountVnd: 5 }, groupId: "1" },
            ["/budget/amountVnd", "/groupId"],
          ],
          [{ datasetVersionId: "1" }, ["/datasetVersionId"]],
          [{ days: [] }, ["/days"]],
          [{ days: [5] }, ["/days/0"]],
        ];
        for (const [change, pointers] of cases)
          expectProblem(await send(change), 400, "validation", pointers);
        expect((await send({ groupId: null })).statusCode).toBe(201);
        expectProblem(
          await send({ datasetVersionId: 2147483647 }),
          404,
          "not-found",
        );
      });

      it("checks every day", async () => {
        const send = (...days: object[]) =>
          call(OWNER, "POST", "/v1/trips", {
            ...personal,
            days: days.map((change) => ({ ...day, ...change })),
          });
        const cases: [object[], string[]][] = [
          [[{ date: "2026-02-29" }], ["/days/0/date"]],
          [[{ date: "2026-12-17" }, { date: "2026-12-17" }], ["/days/1/date"]],
          [[{ date: "2026-12-18" }, { date: "2026-12-17" }], ["/days/1/date"]],
          [[{ date: "0001-01-01", startTime: "00:00" }], ["/days/0/date"]],
          [[{ startTime: "22:00", endTime: "01:00" }], ["/days/0/endTime"]],
          [[{ endTime: "13:00" }], ["/days/0/endTime"]],
          [[{ startTime: "24:00" }], ["/days/0/startTime"]],
          [
            [{ startTime: "9:00", endTime: "24:01" }],
            ["/days/0/startTime", "/days/0/endTime"],
          ],
          [[{ startPlaceId: 99 }], ["/days/0/startPlaceId"]],
          [
            [{}, { date: "2026-12-18", startPlaceId: "99" }],
            ["/days/1/startPlaceId"],
          ],
          [[{ startPlaceId: "p099\u0000" }], ["/days/0/startPlaceId"]],
        ];
        for (const [days, pointers] of cases)
          expectProblem(await send(...days), 400, "validation", pointers);

        const full = await send(
          { date: "2028-02-29", startTime: "00:00", endTime: "24:00" },
          { date: "2028-03-05" },
        );
        expect(full.json()).toMatchObject({
          startsOn: "2028-02-29",
          endsOn: "2028-03-05",
          dayCount: 2,
          days: [
            {
              endTime: "24:00",
              startsAt: "2028-02-28T17:00:00.000Z",
              endsAt: "2028-02-29T17:00:00.000Z",
            },
            {},
          ],
        });
      });

      it("raises the revision only when an edit changes something", async () => {
        const trip = (await call(OWNER, "POST", "/v1/trips", personal)).json();
        const patch = (body: unknown) =>
          call(OWNER, "PATCH", `/v1/trips/${trip.id}`, body);
        test.setNow("2026-12-15T03:00:00.000Z");

        expect((await patch(personal)).json()).toEqual(trip);
        const days = [{ ...day, endTime: "24:00" }];
        const edited = (await patch({ days })).json();
        expect(edited).toMatchObject({
          budget: trip.budget,
          revision: 2,
          createdAt: NOW,
          updatedAt: "2026-12-15T03:00:00.000Z",
          days: [{ endTime: "24:00", endsAt: "2026-12-17T17:00:00.000Z" }],
        });
        const cheaper = await patch({
          budget: { mode: "individual", amountVnd: 0 },
        });
        expect(cheaper.json()).toMatchObject({
          budget: { amountVnd: 0 },
          revision: 3,
          days: [{ endTime: "24:00" }],
        });

        const refused: [object, string[]][] = [
          [{}, [""]],
          [
            { groupId: null, datasetVersionId: 1 },
            ["/groupId", "/datasetVersionId"],
          ],
          [{ budget: { mode: "group" } }, ["/budget/mode"]],
          [
            { days: [{ ...day, startPlaceId: "p999" }] },
            ["/days/0/startPlaceId"],
          ],
        ];
        for (const [body, pointers] of refused)
          expectProblem(await patch(body), 400, "validation", pointers);
        const read = await call(OWNER, "GET", `/v1/trips/${trip.id}`);
        expect(read.json()).toEqual(cheaper.json());
      });

      it("treats the group budget on an edit as nothing to change", async () => {
        const group = await newGroup();
        const trip = (
          await call(OWNER, "POST", "/v1/trips", {
            budget: { mode: "group" },
            groupId: group.id,
            days: [day],
          })
        ).json();
        const patch = (budget: object) =>
          call(OWNER, "PATCH", `/v1/trips/${trip.id}`, { budget });
        expect((await patch({ mode: "group" })).json()).toEqual(trip);
        expectProblem(
          await patch({ mode: "group", amountVnd: 5 }),
          400,
          "validation",
          ["/budget/amountVnd"],
        );
      });
    });
  });
}
