import type { Database } from "../database/database.js";
import type { ReleaseStore } from "./release.store.js";

export class PostgresReleaseStore implements ReleaseStore {
  constructor(private readonly db: Database) {}

  async active(): Promise<number | undefined> {
    const { rows } = await this.db.use((db) =>
      db.query<{ id: number }>(
        "SELECT id FROM travel_planner.dataset_versions WHERE is_active",
      ),
    );
    return rows[0]?.id;
  }

  async isReady(releaseId: number): Promise<boolean> {
    const { rows } = await this.db.use((db) =>
      db.query(
        "SELECT id FROM travel_planner.dataset_versions WHERE id = $1 AND status = 'ready'",
        [releaseId],
      ),
    );
    return rows.length > 0;
  }

  async knownPlaces(
    releaseId: number,
    placeIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    // PostgreSQL refuses text with U+0000, and no place ID contains it.
    const possible = placeIds.filter((id) => !id.includes("\0"));
    if (possible.length === 0) return new Set();
    const { rows } = await this.db.use((db) =>
      db.query<{ id: string }>(
        "SELECT id FROM travel_planner.places WHERE dataset_version_id = $1 AND id = ANY($2::text[])",
        [releaseId, possible],
      ),
    );
    return new Set(rows.map((row) => row.id));
  }
}
