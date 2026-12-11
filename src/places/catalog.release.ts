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

export const publishedManifest: CatalogManifest = {
  label: "Published catalog checked 2026-11-24 (identified by SHA-256)",
  checkedAt: "2026-11-24",
  publisherVersion: null,
  fileHashes: {
    "README.md":
      "cae5ae329e0ab99f6e5f46861bd0da2ec8e6ee68b4df20d362fa29da3fba1dd7",
    "places.json":
      "b2ef9a68dfea5e76dc16f535cecaf60f80e956f94b5debb6eba4499e729c6730",
    "menu_items.json":
      "39614f40b9ee016cd1ba3cf79878c4f6db7780c322bb644f7c0c4f0db355a26c",
    "travel_time_matrix.json":
      "9a00dd2ccc3e06c3c570f0761e1c9503e12f9b0cb90346dfef3d80eb08be7a46",
  },
  counts: { places: 150, menuItems: 602, travelTimes: 22500 },
};

// Keep the publisher's fingerprints above as provenance. The user explicitly
// approved adding checked_at to data/places.json on 2026-12-11; this annotated
// catalog is the runtime default, not a byte-identical publisher release.
export const catalogManifest: CatalogManifest = {
  ...structuredClone(publishedManifest),
  label: "Catalog with team-added checked_at metadata (2026-12-11)",
  fileHashes: {
    ...publishedManifest.fileHashes,
    "places.json":
      "7c0662464079a04d4e061283369c872c7d2797c6f456e9202fdcb0e6eb5f0b3b",
  },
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
  const data = parseCatalog(
    json("places.json"),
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
  return { data, manifest, manifestSha256 };
}
