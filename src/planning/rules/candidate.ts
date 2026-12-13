// Whether a known place may be planned at all: it has opening hours, a ticket
// price and a menu. Shared by the rules that skip non-candidates.

import { isCandidate, type CatalogPlace } from "../../places/catalog.model.js";
import type { CatalogStore } from "../../places/catalog.store.js";

export function isCandidatePlace(
  place: CatalogPlace,
  catalog: CatalogStore,
): boolean {
  const menu = catalog.menuForPlace(place.id);
  return isCandidate(place, menu);
}
