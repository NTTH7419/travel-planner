// Which catalog releases exist and which places they hold. Trips and profiles
// need only this, not the whole catalog.

import { fileURLToPath } from "node:url";
import { loadCatalogFiles } from "./catalog.loader.js";

export interface ReleaseStore {
  // The release new trips use, or undefined before any was activated.
  active(): Promise<number | undefined>;
  isReady(releaseId: number): Promise<boolean>;
  // The given IDs that the release contains.
  knownPlaces(
    releaseId: number,
    placeIds: readonly string[],
  ): Promise<ReadonlySet<string>>;
}

const PUBLISHED_DATA = fileURLToPath(new URL("../../data/", import.meta.url));
export const PUBLISHED_RELEASE = 1;

// The published files as release 1, for tests and local work.
export class FileReleaseStore implements ReleaseStore {
  private places: ReadonlySet<string> | undefined;

  active(): Promise<number> {
    return Promise.resolve(PUBLISHED_RELEASE);
  }

  isReady(releaseId: number): Promise<boolean> {
    return Promise.resolve(releaseId === PUBLISHED_RELEASE);
  }

  knownPlaces(
    releaseId: number,
    placeIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    if (releaseId !== PUBLISHED_RELEASE) return Promise.resolve(new Set());
    this.places ??= new Set(
      loadCatalogFiles(PUBLISHED_DATA).places.map((place) => place.id),
    );
    const places = this.places;
    return Promise.resolve(new Set(placeIds.filter((id) => places.has(id))));
  }
}
