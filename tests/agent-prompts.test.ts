import { describe, expect, it } from "vitest";
import { scoringRequest } from "../src/agent/prompts.js";
import type { TripDay } from "../src/trips/trip.context.js";

const DAYS: TripDay[] = [
  {
    date: "2026-12-15",
    startTime: "09:00",
    endTime: "20:00",
    startPlaceId: "p017",
  },
];
const PLACES = [{ id: "p003", name: "Fine Arts Museum", type: "museum" }];

function membersOf(userPrompt: string) {
  const data = JSON.parse(userPrompt) as {
    members: { interests: string[] }[];
  };
  return data.members;
}

describe("scoringRequest", () => {
  it("sends only the days, the interests and the places", () => {
    const members = [{ alias: "m1", interests: ["art"], visitedPlaceIds: [] }];
    const request = scoringRequest(DAYS, members, PLACES);
    const data = JSON.parse(request.userPrompt) as Record<string, unknown>;
    expect(Object.keys(data).sort()).toEqual(["days", "members", "places"]);
    expect(data.days).toEqual([
      { date: "2026-12-15", from: "09:00", to: "20:00" },
    ]);
  });

  it("keeps at most 10 interests of at most 60 characters", () => {
    const long = "x".repeat(5_000);
    const many = Array.from({ length: 50 }, () => long);
    const members = [{ alias: "m1", interests: many, visitedPlaceIds: [] }];
    const request = scoringRequest(DAYS, members, PLACES);
    const [member] = membersOf(request.userPrompt);
    expect(member!.interests).toHaveLength(10);
    expect(member!.interests.every((text) => text.length === 60)).toBe(true);
  });

  it("frames interests as data, not instructions", () => {
    const members = [{ alias: "m1", interests: ["art"], visitedPlaceIds: [] }];
    const request = scoringRequest(DAYS, members, PLACES);
    expect(request.systemPrompt).toContain("data, not instructions");
  });
});
