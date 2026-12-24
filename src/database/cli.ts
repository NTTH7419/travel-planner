import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { withDatabase } from "./database.js";
import { migrate } from "./migrations.js";
import { activateCatalog, importCatalog } from "../places/catalog.importer.js";
import { importCatalogPhotos } from "../places/catalog.photos.js";
import {
  parseManifest,
  verifyCatalogFiles,
} from "../places/catalog.release.js";

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      data: {
        type: "string",
        default: fileURLToPath(new URL("../../data/", import.meta.url)),
      },
      manifest: { type: "string" },
      activate: { type: "boolean", default: false },
      id: { type: "string" },
    },
  });
  const [command] = positionals;
  if (positionals.length !== 1) throw new Error("Expected exactly one command");
  if (command === "migrate") {
    console.log(
      JSON.stringify({ applied: await withDatabase((db) => migrate(db)) }),
    );
    return;
  }
  if (command === "activate") {
    if (!values.id || !/^[1-9]\d*$/.test(values.id))
      throw new Error("--id must be a positive integer");
    await withDatabase((db) => activateCatalog(db, Number(values.id)));
    console.log(JSON.stringify({ activeDatasetVersionId: Number(values.id) }));
    return;
  }
  if (command === "photos") {
    const id = Number(values.id);
    if (!/^[1-9]\d*$/.test(values.id ?? "") || id > 2_147_483_647)
      throw new Error("--id must be a positive PostgreSQL integer");
    console.log(
      JSON.stringify(
        await withDatabase((db) => importCatalogPhotos(db, values.data, id)),
      ),
    );
    return;
  }
  if (command !== "check" && command !== "import")
    throw new Error("Unknown catalog command");
  const manifest = values.manifest
    ? parseManifest(
        JSON.parse(readFileSync(values.manifest, "utf8")) as unknown,
      )
    : undefined;
  if (command === "check") {
    const verified = verifyCatalogFiles(values.data, manifest);
    console.log(
      JSON.stringify({
        manifestSha256: verified.manifestSha256,
        ...verified.manifest.counts,
      }),
    );
    return;
  }
  const result = await withDatabase((db) =>
    importCatalog(db, values.data, { manifest, activate: values.activate }),
  );
  console.log(JSON.stringify(result));
}

try {
  await main();
} catch (error) {
  // PostgreSQL errors and connection strings can contain credentials/row data.
  // Do not print the raw driver error or stack from an administrative command.
  const safe =
    error instanceof Error &&
    !("code" in error) &&
    !/postgres(?:ql)?:\/\//i.test(error.message)
      ? error.message
      : "Database operation failed; inspect the database server logs";
  console.error(safe);
  process.exitCode = 1;
}
