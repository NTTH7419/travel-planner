import type { Database } from "../database/database.js";
import type { CheckIn, PlaceActivity, VisitKey } from "./visit.model.js";
import type { VisitStore } from "./visit.store.js";

const args = (key: VisitKey) => [key.userId, key.datasetVersionId, key.placeId];

export class PostgresVisitStore implements VisitStore {
  constructor(private readonly db: Database) {}

  bookmarks(userId: number, datasetVersionId: number): Promise<string[]> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ place_id: string }>(
        `SELECT place_id FROM travel_planner.place_bookmarks
          WHERE user_id = $1 AND dataset_version_id = $2
          ORDER BY place_id COLLATE "C"`,
        [userId, datasetVersionId],
      );
      return rows.map((row) => row.place_id);
    });
  }

  checkIns(userId: number, datasetVersionId: number): Promise<CheckIn[]> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{
        place_id: string;
        checked_in_at: Date;
      }>(
        `SELECT place_id, checked_in_at FROM travel_planner.place_check_ins
          WHERE user_id = $1 AND dataset_version_id = $2
          ORDER BY place_id COLLATE "C"`,
        [userId, datasetVersionId],
      );
      return rows.map(({ place_id, checked_in_at }) => ({
        placeId: place_id,
        checkedInAt: new Date(checked_in_at).toISOString(),
      }));
    });
  }

  activity(key: VisitKey): Promise<PlaceActivity> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{
        bookmarked: boolean;
        checked_in_at: Date | null;
        my_stars: number | null;
        count: number;
        average: number | null;
      }>(
        `SELECT
           EXISTS(SELECT 1 FROM travel_planner.place_bookmarks
            WHERE user_id = $1 AND dataset_version_id = $2 AND place_id = $3) AS bookmarked,
           (SELECT checked_in_at FROM travel_planner.place_check_ins
            WHERE user_id = $1 AND dataset_version_id = $2 AND place_id = $3) AS checked_in_at,
           max(stars) FILTER (WHERE user_id = $1) AS my_stars,
           count(*)::integer AS count,
           avg(stars)::double precision AS average
          FROM travel_planner.place_reviews WHERE dataset_version_id = $2 AND place_id = $3`,
        args(key),
      );
      const row = rows[0]!;
      return {
        wantToGo: row.bookmarked,
        checkedInAt:
          row.checked_in_at === null
            ? null
            : new Date(row.checked_in_at).toISOString(),
        myStars: row.my_stars,
        rating: { count: row.count, averageStars: row.average },
      };
    });
  }

  setBookmark(key: VisitKey, saved: boolean): Promise<void> {
    return this.db.use(async (db) => {
      await db.query(
        saved
          ? `INSERT INTO travel_planner.place_bookmarks (user_id, dataset_version_id, place_id)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`
          : `DELETE FROM travel_planner.place_bookmarks
              WHERE user_id = $1 AND dataset_version_id = $2 AND place_id = $3`,
        args(key),
      );
    });
  }

  checkIn(key: VisitKey, at: Date): Promise<string> {
    return this.db.transaction(async (db) => {
      await db.query(
        `INSERT INTO travel_planner.place_check_ins (user_id, dataset_version_id, place_id, checked_in_at)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [...args(key), at],
      );
      // A second statement observes a concurrently committed first check-in.
      const { rows } = await db.query<{ checked_in_at: Date }>(
        `SELECT checked_in_at FROM travel_planner.place_check_ins
          WHERE user_id = $1 AND dataset_version_id = $2 AND place_id = $3`,
        args(key),
      );
      return new Date(rows[0]!.checked_in_at).toISOString();
    });
  }

  review(key: VisitKey, stars: number): Promise<boolean> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ stars: number }>(
        `INSERT INTO travel_planner.place_reviews (user_id, dataset_version_id, place_id, stars)
         SELECT user_id, dataset_version_id, place_id, $4
           FROM travel_planner.place_check_ins
          WHERE user_id = $1 AND dataset_version_id = $2 AND place_id = $3
         ON CONFLICT (user_id, dataset_version_id, place_id) DO UPDATE SET stars = EXCLUDED.stars
         RETURNING stars`,
        [...args(key), stars],
      );
      return rows.length === 1;
    });
  }
}
