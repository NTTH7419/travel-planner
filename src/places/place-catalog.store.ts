// Where the Places API finds ready catalog releases. createApp() reads the
// published files; the deployment reads PostgreSQL (place-catalog.postgres.ts).

import { fileURLToPath } from "node:url";
import { loadCatalogFiles } from "./catalog.loader.js";
import { buildRelease, type CatalogRelease } from "./place.model.js";
import { PUBLISHED_RELEASE } from "./release.store.js";

export interface PlaceCatalogStore {
  // The active ready release, or undefined when none is configured.
  active(): Promise<number | undefined>;
  // A ready release, or undefined when it is absent or still importing.
  release(id: number): Promise<CatalogRelease | undefined>;
}

const PUBLISHED_DATA = fileURLToPath(new URL("../../data/", import.meta.url));

// The offline fixture of docs/contract/places.md section 6.
export const FIXTURE_VERSION = {
  id: PUBLISHED_RELEASE,
  label: "places-checked-2026-11-24",
  publisherVersion: null,
  checkedAt: "2026-11-24",
} as const;

// The unchanged published files as release 1, without photos. Loaded on first
// use, so apps that never search do not read the files.
export class FilePlaceCatalog implements PlaceCatalogStore {
  private loaded: CatalogRelease | undefined;

  active(): Promise<number> {
    return Promise.resolve(PUBLISHED_RELEASE);
  }

  release(id: number): Promise<CatalogRelease | undefined> {
    if (id !== PUBLISHED_RELEASE) return Promise.resolve(undefined);
    if (!this.loaded) {
      const data = loadCatalogFiles(PUBLISHED_DATA);
      this.loaded = buildRelease(FIXTURE_VERSION, data.places, data.menuItems);
    }
    return Promise.resolve(this.loaded);
  }
}
