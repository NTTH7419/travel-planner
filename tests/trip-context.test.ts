import { describe, expect, it } from "vitest";
import {
  aliasOf,
  bindParticipants,
  sameParticipants,
  userIdOf,
} from "../src/trips/trip.context.js";

describe("participant aliases", () => {
  it("numbers group members by ascending user id, whatever the input order", () => {
    const input = [87, 9, 41];
    expect(bindParticipants("group", input)).toEqual([
      { userId: 9, alias: "m1" },
      { userId: 41, alias: "m2" },
      { userId: 87, alias: "m3" },
    ]);
    expect(input).toEqual([87, 9, 41]);
  });

  it("calls the owner of a personal trip me, and a lone group member m1", () => {
    expect(bindParticipants("individual", [87])).toEqual([
      { userId: 87, alias: "me" },
    ]);
    expect(bindParticipants("group", [87])).toEqual([
      { userId: 87, alias: "m1" },
    ]);
  });

  it("translates in both directions", () => {
    const run = bindParticipants("group", [87, 41]);
    expect(userIdOf(run, "m2")).toBe(87);
    expect(aliasOf(run, 41)).toBe("m1");
  });

  it("never reads a user id out of an alias", () => {
    const run = bindParticipants("group", [87, 41]);
    for (const alias of ["41", "m41", "m3", "M1", " m1", "me"])
      expect(() => userIdOf(run, alias)).toThrow();
    expect(() => aliasOf(run, 1)).toThrow();
  });

  it("refuses an empty run, a repeated user and a shared personal trip", () => {
    expect(() => bindParticipants("group", [])).toThrow();
    expect(() => bindParticipants("group", [1, 1])).toThrow();
    expect(() => bindParticipants("individual", [1, 2])).toThrow();
  });
});

describe("sameParticipants", () => {
  const fresh = bindParticipants("group", [3, 1]);

  it("matches a run read back from jsonb, whose keys come in another order", () => {
    const stored = fresh.map(({ userId, alias }) => ({ alias, userId }));
    expect(JSON.stringify(stored)).not.toBe(JSON.stringify(fresh));
    expect(sameParticipants(fresh, stored)).toBe(true);
  });

  it("refuses a different member, alias or count", () => {
    expect(sameParticipants(fresh, bindParticipants("group", [1, 4]))).toBe(
      false,
    );
    expect(sameParticipants(fresh, [fresh[1]!, fresh[0]!])).toBe(false);
    expect(sameParticipants(fresh, bindParticipants("group", [1, 3, 5]))).toBe(
      false,
    );
  });
});
