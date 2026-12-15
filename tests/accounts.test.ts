// Profiles, groups and trips through createApp(), and its seeded data.

import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { accountsSuite } from "./accounts.suite.js";

accountsSuite("accounts in memory", () => {
  let now = new Date(0);
  return Promise.resolve({
    app: createApp({ now: () => now }),
    setNow: (text: string) => {
      now = new Date(text);
    },
  });
});

describe("the seeded accounts", () => {
  async function read(url: string, token: string) {
    const response = await createApp().inject({
      url,
      headers: { authorization: `Bearer ${token}` },
    });
    return [response.statusCode, response.json()];
  }

  it("has the profiles of the profile contract", async () => {
    expect(await read("/v1/me", "user-1")).toEqual([
      200,
      {
        id: 1,
        displayName: "Member 1",
        interests: ["history", "cafe"],
        visitedPlaceIds: ["p001"],
      },
    ]);
  });

  it("has the group of the groups contract", async () => {
    const [status, group] = await read("/v1/groups/1", "user-2");
    expect(status).toBe(200);
    expect(group).toMatchObject({
      name: "PA2 test group",
      ownerId: 1,
      totalBudgetVnd: 2_000_000,
      myCapVnd: 600_000,
      lowestCapVnd: 400_000,
      revision: 1,
      members: [
        { userId: 1, displayName: "Member 1", role: "owner", capVnd: 400_000 },
        { userId: 2, displayName: "Member 2", role: "member", capVnd: 600_000 },
      ],
      invites: [],
    });
  });

  it("has the trips of the trips contract", async () => {
    expect(await read("/v1/trips/100", "user-2")).toMatchObject([
      200,
      {
        groupId: 1,
        ownerId: 1,
        budget: { mode: "group" },
        startsOn: "2026-12-12",
      },
    ]);
    expect(await read("/v1/trips/101", "user-3")).toMatchObject([
      200,
      { groupId: null, budget: { amountVnd: 500_000 } },
    ]);
    expect((await read("/v1/trips/101", "user-1"))[0]).toBe(404);
    expect((await read("/v1/trips/1", "user-1"))[0]).toBe(404);
  });

  it("keeps each app's data to itself", async () => {
    const changed = createApp();
    await changed.inject({
      method: "PATCH",
      url: "/v1/me",
      headers: { authorization: "Bearer user-1" },
      payload: JSON.stringify({ displayName: "Changed" }),
    });
    const [, profile] = await read("/v1/me", "user-1");
    expect(profile.displayName).toBe("Member 1");
  });
});
