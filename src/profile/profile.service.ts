import type { ReleaseStore } from "../places/release.store.js";
import type { ReadBody } from "../shared/input.js";
import {
  placeIdsIn,
  readProfileChange,
  type Profile,
} from "./profile.model.js";
import type { ProfileStore } from "./profile.store.js";

export class ProfileService {
  constructor(
    private readonly profiles: ProfileStore,
    private readonly releases: ReleaseStore,
  ) {}

  async get(userId: number): Promise<Profile> {
    const profile = await this.profiles.find(userId, await this.release());
    if (!profile) throw new Error("A signed-in user has no profile");
    return profile;
  }

  async role(userId: number) {
    return { role: await this.profiles.roleOf(userId) };
  }

  async update(userId: number, readBody: ReadBody): Promise<Profile> {
    const body = readBody();
    const releaseId = await this.release();
    const known = await this.releases.knownPlaces(releaseId, placeIdsIn(body));
    const change = readProfileChange(body, known);
    return this.profiles.update(userId, releaseId, change);
  }

  private async release(): Promise<number> {
    const releaseId = await this.releases.active();
    if (releaseId === undefined)
      throw new Error("No catalog release is active");
    return releaseId;
  }
}
