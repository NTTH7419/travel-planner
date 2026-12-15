// The published catalog files in data/, read once per process and shared:
// they never change. The agent and the validator use them on every run.

import { fileURLToPath } from "node:url";
import { loadCatalogFiles } from "./catalog.loader.js";
import { CatalogStore } from "./catalog.store.js";

export const PUBLISHED_DATA = fileURLToPath(
  new URL("../../data/", import.meta.url),
);

let catalog: CatalogStore | undefined;

export function publishedCatalog(): CatalogStore {
  catalog ??= new CatalogStore(loadCatalogFiles(PUBLISHED_DATA));
  return catalog;
}
