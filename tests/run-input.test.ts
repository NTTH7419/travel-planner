// What a planning run receives: everything from the stores, nothing that
// identifies a person.

import { describe, expect, it } from "vitest";
import { seedGroups } from "../src/groups/group.store.js";
import { FileReleaseStore } from "../src/places/release.store.js";
import { seedProfiles } from "../src/profile/profile.store.js";
import { TripService } from "../src/trips/trip.service.js";
import { seedTrips } from "../src/trips/trip.store.js";

function service(now = "2026-12-11T17:00:00.000Z") {
  const profiles = seedProfiles();
  const groups = seedGroups((userId) => profiles.nameOf(userId));
  const trips = new TripService({
    trips: seedTrips(),
    groups,
    profiles,
    releases: new FileReleaseStore(),
    now: () => new Date(now),
  });
  return { trips, groups };
}

describe("runInput", () => {
  it("describes a group trip through aliases", async () => {
    const { identity, context } = await service().trips.runInput(2, 100);

    expect(context).toEqual({
      asOf: "2026-12-12", // 00:00 in Vietnam, still 11 December in UTC
      days: [
        {
          date: "2026-12-12",
          startTime: "10:00",
          endTime: "18:00",
          startPlaceId: "p001",
        },
      ],
      participants: [
        {
          alias: "m1",
          capVnd: 400_000,
          interests: ["history", "cafe"],
          visitedPlaceIds: ["p001"],
        },
        {
          alias: "m2",
          capVnd: 600_000,
          interests: ["food"],
          visitedPlaceIds: [],
        },
      ],
      budget: { mode: "group", totalBudgetVnd: 2_000_000 },
    });
    expect(identity).toEqual({
      ownerId: 2, // who started the run, not who created the trip
      tripId: 100,
      tripRevision: 1,
      groupId: 1,
      datasetVersionId: 1,
      participants: [
        { userId: 1, alias: "m1" },
        { userId: 2, alias: "m2" },
      ],
    });
  });

  it("never carries a name", async () => {
    const { context } = await service().trips.runInput(1, 100);
    expect(JSON.stringify(context)).not.toContain("Member");
  });

  it("describes a personal trip as me, without a cap", async () => {
    const { identity, context } = await service().trips.runInput(3, 101);
    expect(context.budget).toEqual({ mode: "individual", amountVnd: 500_000 });
    expect(context.participants).toEqual([
      { alias: "me", capVnd: null, interests: [], visitedPlaceIds: [] },
    ]);
    expect(identity.groupId).toBeNull();
  });

  it("reads the current cap and total", async () => {
    const { trips, groups } = service();
    await groups.setCap(1, 1, 0);
    await groups.update(1, { totalBudgetVnd: 5 });
    const { context } = await trips.runInput(1, 100);
    expect(context.participants[0]!.capVnd).toBe(0);
    expect(context.budget).toEqual({ mode: "group", totalBudgetVnd: 5 });
  });

  it.each([
    [3, 100],
    [1, 101],
    [1, 999],
    [1, undefined],
  ])("hides a trip user %s may not see (%s)", async (userId, tripId) => {
    await expect(
      service().trips.runInput(userId, tripId),
    ).rejects.toMatchObject({ slug: "not-found", detail: "No such trip" });
  });
});
