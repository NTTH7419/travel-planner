import type { SignedInUsers } from "../auth/supabase.js";
import type { Database, SqlSession } from "../database/database.js";
import type { AccountRole, Profile, ProfileChange } from "./profile.model.js";
import type { ProfileStore } from "./profile.store.js";

export class PostgresProfileStore implements ProfileStore, SignedInUsers {
  constructor(private readonly db: Database) {}

  roleOf(userId: number): Promise<AccountRole> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ role: AccountRole }>(
        "SELECT role FROM travel_planner.account_roles WHERE user_id = $1",
        [userId],
      );
      return rows[0]?.role ?? "member";
    });
  }

  idOf(subject: string): Promise<number> {
    return this.db.use(async (db) => {
      const find = async () => {
        const { rows } = await db.query<{ id: number }>(
          "SELECT id FROM travel_planner.users WHERE auth_subject = $1",
          [subject],
        );
        return rows[0]?.id;
      };
      const known = await find();
      if (known !== undefined) return known;
      // Two first requests can arrive together; only one inserts.
      await db.query(
        "INSERT INTO travel_planner.users (auth_subject) VALUES ($1) ON CONFLICT (auth_subject) DO NOTHING",
        [subject],
      );
      return (await find())!;
    });
  }

  find(userId: number, releaseId: number): Promise<Profile | undefined> {
    return this.db.use((db) => findProfile(db, userId, releaseId));
  }

  update(
    userId: number,
    releaseId: number,
    change: ProfileChange,
  ): Promise<Profile> {
    return this.db.transaction(async (db) => {
      // Locks the user, so two edits of the same list cannot interleave.
      await db.query(
        "UPDATE travel_planner.users SET display_name = coalesce($2, display_name) WHERE id = $1",
        [userId, change.displayName ?? null],
      );
      if (change.interests) {
        await db.query(
          "DELETE FROM travel_planner.user_interests WHERE user_id = $1",
          [userId],
        );
        await db.query(
          `INSERT INTO travel_planner.user_interests (user_id, interest, position)
           SELECT $1, interest, position
           FROM unnest($2::text[]) WITH ORDINALITY AS sent (interest, position)`,
          [userId, change.interests],
        );
      }
      if (change.visitedPlaceIds) {
        await db.query(
          "DELETE FROM travel_planner.user_visited_places WHERE user_id = $1 AND dataset_version_id = $2",
          [userId, releaseId],
        );
        await db.query(
          `INSERT INTO travel_planner.user_visited_places (user_id, dataset_version_id, place_id, position)
           SELECT $1, $2, place_id, position
           FROM unnest($3::text[]) WITH ORDINALITY AS sent (place_id, position)`,
          [userId, releaseId, change.visitedPlaceIds],
        );
      }
      return (await findProfile(db, userId, releaseId))!;
    });
  }
}

async function findProfile(
  db: SqlSession,
  userId: number,
  releaseId: number,
): Promise<Profile | undefined> {
  const { rows } = await db.query<Profile>(
    `SELECT id,
       coalesce(display_name, 'User ' || id) AS "displayName",
       ARRAY(SELECT interest FROM travel_planner.user_interests
             WHERE user_id = users.id ORDER BY position) AS interests,
       ARRAY(SELECT place_id FROM travel_planner.user_visited_places
             WHERE user_id = users.id AND dataset_version_id = $2 ORDER BY position)
       || ARRAY(SELECT check_in.place_id FROM travel_planner.place_check_ins check_in
                 WHERE check_in.user_id = users.id AND check_in.dataset_version_id = $2
                   AND NOT EXISTS (SELECT 1 FROM travel_planner.user_visited_places declared
                                  WHERE declared.user_id = check_in.user_id
                                    AND declared.dataset_version_id = check_in.dataset_version_id
                                    AND declared.place_id = check_in.place_id)
                 ORDER BY check_in.place_id COLLATE "C") AS "visitedPlaceIds"
     FROM travel_planner.users WHERE id = $1`,
    [userId, releaseId],
  );
  return rows[0];
}
