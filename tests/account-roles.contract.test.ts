import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { expectProblem, savePlan } from "./helpers.js";

describe("the signed-in account's role", () => {
  let server: ReturnType<typeof createApp>;
  beforeEach(() => {
    server = createApp();
  });
  afterEach(() => server.close());

  it.each([
    ["user-1", "member"],
    ["user-2", "member"],
    ["user-3", "member"],
    ["user-4", "business"],
    ["user-5", "admin"],
  ])("reads %s's assigned role", async (token, role) => {
    const response = await server.inject({
      url: "/v1/me/role",
      headers: { authorization: `Bearer ${token}`, "x-user-id": "5" },
    });
    expect(response.statusCode).toBe(200);
    expect(response.headers["content-type"]).toMatch(/^application\/json/);
    expect(response.json()).toEqual({ role });
  });

  it.each(["", "Bearer unknown"])("requires authentication", async (auth) => {
    const response = await server.inject({
      url: "/v1/me/role",
      headers: { authorization: auth },
    });
    expect(response.statusCode).toBe(401);
    expect(response.headers["content-type"]).toMatch(
      /application\/problem\+json/,
    );
    expect(response.json().type).toBe(
      "https://travel-planner.example/problems/unauthenticated",
    );
  });

  it("a profile edit cannot assign an account role", async () => {
    const headers = { authorization: "Bearer user-1" };
    const change = await server.inject({
      method: "PATCH",
      url: "/v1/me",
      headers,
      payload: { displayName: "Updated", role: "admin" },
    });
    expect(change.statusCode).toBe(200);
    expect(change.json().displayName).toBe("Updated");
    const response = await server.inject({ url: "/v1/me/role", headers });
    expect(response.json()).toEqual({ role: "member" });
  });

  it.each(["user-4", "user-5"])(
    "keeps %s outside the fixed PA2 Save v1 accounts",
    async (token) => {
      const response = await savePlan(server, { token });
      expectProblem(response, "unauthenticated");
      expect(response.headers["www-authenticate"]).toBe("Bearer");
    },
  );
});
