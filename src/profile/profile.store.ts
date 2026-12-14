// Storage behind profiles, with the in-memory version for tests.

import type { Profile, ProfileChange } from "./profile.model.js";

export interface ProfileStore {
  // Visited places are those of one catalog release.
  find(userId: number, releaseId: number): Promise<Profile | undefined>;
  update(
    userId: number,
    releaseId: number,
    change: ProfileChange,
  ): Promise<Profile>;
}

export class MemoryProfileStore implements ProfileStore {
  private readonly profiles: Map<number, Profile>;

  constructor(profiles: readonly Profile[]) {
    this.profiles = new Map(profiles.map((profile) => [profile.id, profile]));
  }

  nameOf(userId: number): string {
    return this.profiles.get(userId)?.displayName ?? `User ${userId}`;
  }

  find(userId: number): Promise<Profile | undefined> {
    return Promise.resolve(this.profiles.get(userId));
  }

  async update(
    userId: number,
    _releaseId: number,
    change: ProfileChange,
  ): Promise<Profile> {
    const current = this.profiles.get(userId);
    if (!current) throw new Error("The user does not exist");
    const next = { ...current, ...change };
    this.profiles.set(userId, next);
    return Promise.resolve(next);
  }
}

// docs/contract/profile.md, section 5.
export function seedProfiles(): MemoryProfileStore {
  return new MemoryProfileStore([
    {
      id: 1,
      displayName: "Member 1",
      interests: ["history", "cafe"],
      visitedPlaceIds: ["p001"],
    },
    {
      id: 2,
      displayName: "Member 2",
      interests: ["food"],
      visitedPlaceIds: [],
    },
    { id: 3, displayName: "Member 3", interests: [], visitedPlaceIds: [] },
  ]);
}
