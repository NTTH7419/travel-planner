import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseCatalog } from "./catalog.loader.js";
import type { CatalogData } from "./catalog.model.js";

export const CATALOG_FILES = [
  "README.md",
  "places.json",
  "menu_items.json",
  "travel_time_matrix.json",
] as const;
type CatalogFile = (typeof CATALOG_FILES)[number];

export interface CatalogManifest {
  label: string;
  checkedAt: string;
  publisherVersion: string | null;
  fileHashes: Record<CatalogFile, string>;
  counts: { places: number; menuItems: number; travelTimes: number };
}

// The product owners' files, byte for byte, from commit 08efff7 of
// https://github.com/DuyITLOR/ai-travel-planner. Never edit or re-save them.
export const catalogManifest: CatalogManifest = {
  label:
    "Published catalog checked 2026-11-24 (product owners' commit 08efff7)",
  checkedAt: "2026-11-24",
  publisherVersion: null,
  fileHashes: {
    "README.md":
      "32e7993e36034436fa8dce8562a881b24ea2daab5bed53cfddb6592d7550b276",
    "places.json":
      "c74c2d8543827468af44302c95888900240e30e171746a4960c4184cdcd0434b",
    "menu_items.json":
      "a230b0e51f1d59d7be6ec67123cc74960dff837198d6bcb8d4050b6937eb2e95",
    "travel_time_matrix.json":
      "98d14d6369938a35e51482ca44207a649cb75052dfa5ca80a9ed8d59e751f535",
  },
  counts: { places: 150, menuItems: 602, travelTimes: 22500 },
};

export function parseManifest(value: unknown): CatalogManifest {
  const manifest = value as CatalogManifest | null;
  if (
    !manifest ||
    typeof manifest.label !== "string" ||
    !manifest.label.trim() ||
    typeof manifest.checkedAt !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(manifest.checkedAt) ||
    !Number.isFinite(Date.parse(manifest.checkedAt)) ||
    new Date(manifest.checkedAt).toISOString().slice(0, 10) !==
      manifest.checkedAt ||
    (manifest.publisherVersion !== null &&
      (typeof manifest.publisherVersion !== "string" ||
        !manifest.publisherVersion.trim())) ||
    !manifest.fileHashes ||
    Object.keys(manifest.fileHashes).length !== CATALOG_FILES.length ||
    CATALOG_FILES.some(
      (file) => !/^[0-9a-f]{64}$/.test(manifest.fileHashes[file] ?? ""),
    ) ||
    !manifest.counts ||
    ["places", "menuItems", "travelTimes"].some((key) => {
      const count = manifest.counts[key as keyof CatalogManifest["counts"]];
      return !Number.isSafeInteger(count) || count < 1;
    })
  ) {
    throw new Error("Invalid trusted catalog manifest");
  }
  return structuredClone(manifest);
}

export interface VerifiedCatalog {
  manifest: CatalogManifest;
  manifestSha256: string;
  data: CatalogData;
  publishedPlaces: unknown;
}

export function verifyCatalogFiles(
  directory: string,
  expected: CatalogManifest = catalogManifest,
): VerifiedCatalog {
  const manifest = parseManifest(expected);
  const files = new Map<CatalogFile, Buffer>();
  for (const file of CATALOG_FILES) {
    const bytes = readFileSync(join(directory, file));
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (hash !== manifest.fileHashes[file])
      throw new Error(`SHA-256 mismatch: ${file}`);
    files.set(file, bytes);
  }
  // Parse exactly the bytes that were hashed, avoiding a second filesystem read.
  const json = (file: CatalogFile): unknown =>
    JSON.parse(files.get(file)!.toString("utf8")) as unknown;
  const publishedPlaces = json("places.json");
  const data = parseCatalog(
    publishedPlaces,
    json("menu_items.json"),
    json("travel_time_matrix.json"),
  );
  if (
    data.places.length !== manifest.counts.places ||
    data.menuItems.length !== manifest.counts.menuItems ||
    data.matrix.placeIds.length ** 2 !== manifest.counts.travelTimes
  )
    throw new Error("Catalog counts do not match the trusted manifest");
  const manifestSha256 = createHash("sha256")
    .update(
      JSON.stringify(
        CATALOG_FILES.map((file) => [file, manifest.fileHashes[file]]),
      ),
    )
    .digest("hex");
  return { data, manifest, manifestSha256, publishedPlaces };
}
