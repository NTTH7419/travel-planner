import type { Database } from "../database/database.js";
import { pageOffset, type Page, type PageRequest } from "../shared/input.js";
import {
  pairOf,
  type CompanionReport,
  type KeptScore,
  type Person,
  type PersonName,
} from "./companion.model.js";
import type { CompanionStore } from "./companion.store.js";
import type { MatchEvent } from "./match-scorer.js";

const PERSON = `u.id, coalesce(u.display_name, 'User ' || u.id) AS "displayName",
  ARRAY(SELECT interest FROM travel_planner.user_interests
        WHERE user_id = u.id ORDER BY position) AS interests`;

// The people $1 may see: both opted in, neither blocked the other.
const VISIBLE = `travel_planner.companion_opt_ins other
  JOIN travel_planner.users u ON u.id = other.user_id
  WHERE other.user_id <> $1
    AND EXISTS (SELECT 1 FROM travel_planner.companion_opt_ins WHERE user_id = $1)
    AND NOT EXISTS (
      SELECT 1 FROM travel_planner.companion_blocks
       WHERE (blocker_id = $1 AND blocked_id = other.user_id)
          OR (blocker_id = other.user_id AND blocked_id = $1))`;

type ScoreRow = {
  other_id: number;
  interests_key: string;
  score: number;
  reason: string;
  scored_at: Date | string;
};

type ReportRow = {
  id: number;
  reporter_id: number;
  reporter_name: string;
  reported_id: number;
  reported_name: string;
  reason: string;
  created_at: Date | string;
};

function reportOf(row: ReportRow): CompanionReport {
  return {
    id: row.id,
    reporter: { id: row.reporter_id, displayName: row.reporter_name },
    reported: { id: row.reported_id, displayName: row.reported_name },
    reason: row.reason,
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export class PostgresCompanionStore implements CompanionStore {
  constructor(private readonly db: Database) {}

  async isOptedIn(userId: number): Promise<boolean> {
    const rows = await this.rows(
      "SELECT 1 FROM travel_planner.companion_opt_ins WHERE user_id = $1",
      [userId],
    );
    return rows.length > 0;
  }

  async optIn(userId: number, at: Date): Promise<void> {
    await this.rows(
      `INSERT INTO travel_planner.companion_opt_ins (user_id, opted_in_at)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [userId, at],
    );
  }

  async optOut(userId: number): Promise<void> {
    await this.rows(
      "DELETE FROM travel_planner.companion_opt_ins WHERE user_id = $1",
      [userId],
    );
  }

  async person(userId: number): Promise<Person> {
    const rows = await this.rows<Person>(
      `SELECT ${PERSON} FROM travel_planner.users u WHERE u.id = $1`,
      [userId],
    );
    return rows[0]!;
  }

  async list(viewerId: number, page: PageRequest): Promise<Page<Person>> {
    const [counted] = await this.rows<{ total: number }>(
      `SELECT count(*)::integer AS total FROM ${VISIBLE}`,
      [viewerId],
    );
    const items = await this.rows<Person>(
      `SELECT ${PERSON} FROM ${VISIBLE} ORDER BY u.id LIMIT $2 OFFSET $3`,
      [viewerId, page.pageSize, pageOffset(page)],
    );
    return { items, total: counted!.total };
  }

  async find(viewerId: number, userId: number): Promise<Person | undefined> {
    const rows = await this.rows<Person>(
      `SELECT ${PERSON} FROM ${VISIBLE} AND u.id = $2`,
      [viewerId, userId],
    );
    return rows[0];
  }

  async scores(userId: number, otherIds: readonly number[]) {
    const rows = await this.rows<ScoreRow>(
      `SELECT CASE WHEN low_user_id = $1 THEN high_user_id ELSE low_user_id END AS other_id,
              interests_key, score, reason, scored_at
         FROM travel_planner.companion_scores
        WHERE (low_user_id = $1 AND high_user_id = ANY($2::integer[]))
           OR (high_user_id = $1 AND low_user_id = ANY($2::integer[]))`,
      [userId, otherIds],
    );
    const found = new Map<number, KeptScore>();
    for (const row of rows) {
      const { score, reason, interests_key: interestsKey } = row;
      const scoredAt = new Date(row.scored_at).toISOString();
      found.set(row.other_id, { score, reason, interestsKey, scoredAt });
    }
    return found;
  }

  async keepScore(
    oneId: number,
    otherId: number,
    kept: KeptScore,
  ): Promise<void> {
    const { lowId, highId } = pairOf(oneId, otherId);
    const { interestsKey, score, reason, scoredAt } = kept;
    await this.rows(
      `INSERT INTO travel_planner.companion_scores
         (low_user_id, high_user_id, interests_key, score, reason, scored_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (low_user_id, high_user_id) DO UPDATE SET
         interests_key = excluded.interests_key, score = excluded.score,
         reason = excluded.reason, scored_at = excluded.scored_at`,
      [lowId, highId, interestsKey, score, reason, scoredAt],
    );
  }

  async block(blockerId: number, blockedId: number): Promise<void> {
    await this.rows(
      `INSERT INTO travel_planner.companion_blocks (blocker_id, blocked_id)
       VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [blockerId, blockedId],
    );
  }

  async unblock(blockerId: number, blockedId: number): Promise<void> {
    await this.rows(
      `DELETE FROM travel_planner.companion_blocks
        WHERE blocker_id = $1 AND blocked_id = $2`,
      [blockerId, blockedId],
    );
  }

  blockedBy(blockerId: number): Promise<readonly PersonName[]> {
    return this.rows<PersonName>(
      `SELECT u.id, coalesce(u.display_name, 'User ' || u.id) AS "displayName"
         FROM travel_planner.companion_blocks b
         JOIN travel_planner.users u ON u.id = b.blocked_id
        WHERE b.blocker_id = $1 ORDER BY u.id`,
      [blockerId],
    );
  }

  async report(
    reporterId: number,
    reportedId: number,
    reason: string,
    at: Date,
  ) {
    const rows = await this.rows<{ id: number }>(
      `INSERT INTO travel_planner.companion_reports
         (reporter_id, reported_id, reason, created_at)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [reporterId, reportedId, reason, at],
    );
    return { id: rows[0]!.id, createdAt: at.toISOString() };
  }

  async reports(page: PageRequest): Promise<Page<CompanionReport>> {
    const [counted] = await this.rows<{ total: number }>(
      "SELECT count(*)::integer AS total FROM travel_planner.companion_reports",
    );
    const rows = await this.rows<ReportRow>(
      `SELECT r.id, r.reason, r.created_at, r.reporter_id, r.reported_id,
              coalesce(a.display_name, 'User ' || a.id) AS reporter_name,
              coalesce(b.display_name, 'User ' || b.id) AS reported_name
         FROM travel_planner.companion_reports r
         JOIN travel_planner.users a ON a.id = r.reporter_id
         JOIN travel_planner.users b ON b.id = r.reported_id
        ORDER BY r.id DESC LIMIT $1 OFFSET $2`,
      [page.pageSize, pageOffset(page)],
    );
    return { items: rows.map(reportOf), total: counted!.total };
  }

  // Locking the caller makes their requests take turns.
  reserveModelCall(callerId: number, at: Date, since: Date, max: number) {
    return this.db.transaction(async (db) => {
      await db.query(
        "SELECT 1 FROM travel_planner.users WHERE id = $1 FOR UPDATE",
        [callerId],
      );
      const { rows } = await db.query<{ total: number }>(
        `SELECT count(*)::integer AS total FROM travel_planner.companion_model_calls
          WHERE caller_id = $1 AND called_at > $2`,
        [callerId, since],
      );
      if (rows[0]!.total >= max) return false;
      await db.query(
        `INSERT INTO travel_planner.companion_model_calls (caller_id, called_at)
         VALUES ($1, $2)`,
        [callerId, at],
      );
      return true;
    });
  }

  async recordEvent(event: MatchEvent): Promise<void> {
    await this.rows(
      `INSERT INTO travel_planner.companion_events (recorded_at, event)
       VALUES ($1, $2::jsonb)`,
      [event.at, JSON.stringify(event)],
    );
  }

  async eventsSince(since: Date): Promise<readonly MatchEvent[]> {
    const rows = await this.rows<{ event: MatchEvent }>(
      `SELECT event FROM travel_planner.companion_events
        WHERE recorded_at >= $1 ORDER BY recorded_at`,
      [since],
    );
    return rows.map(({ event }) => event);
  }

  private rows<Row extends object>(
    sql: string,
    values: unknown[] = [],
  ): Promise<Row[]> {
    return this.db.use(async (db) => {
      const result = await db.query<Row>(sql, values);
      return result.rows;
    });
  }
}
