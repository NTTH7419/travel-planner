import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { transaction, type SqlSession } from "./database.js";

export const migrationsDirectory = fileURLToPath(
  new URL("../../migrations/", import.meta.url),
);

export async function migrate(
  db: SqlSession,
  directory = migrationsDirectory,
): Promise<string[]> {
  const names = (await readdir(directory))
    .filter((name) => /^\d{3}_[a-z0-9_]+\.sql$/.test(name))
    .sort();
  if (names.length === 0) throw new Error("No SQL migrations found");
  return transaction(db, async () => {
    await db.query("SELECT pg_advisory_xact_lock(73031, 1)");
    await db.execute(`
      CREATE SCHEMA IF NOT EXISTS travel_planner_migrations;
      REVOKE ALL ON SCHEMA travel_planner_migrations FROM PUBLIC;
      CREATE TABLE IF NOT EXISTS travel_planner_migrations.applied (
        name text PRIMARY KEY,
        sha256 text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `);
    const { rows } = await db.query<{ name: string; sha256: string }>(
      "SELECT name, sha256 FROM travel_planner_migrations.applied ORDER BY name",
    );
    if (rows.some((row, index) => names[index] !== row.name))
      throw new Error(
        "Applied migrations must remain an unchanged ordered prefix",
      );
    const applied = new Map(rows.map((row) => [row.name, row.sha256]));
    const added: string[] = [];
    for (const name of names) {
      const sql = await readFile(join(directory, name), "utf8");
      const hash = createHash("sha256").update(sql).digest("hex");
      if (applied.has(name)) {
        if (applied.get(name) !== hash)
          throw new Error(`Applied migration changed: ${name}`);
        continue;
      }
      await db.execute(sql);
      await db.query(
        "INSERT INTO travel_planner_migrations.applied (name, sha256) VALUES ($1, $2)",
        [name, hash],
      );
      added.push(name);
    }
    return added;
  });
}
