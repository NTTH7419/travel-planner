// ReportStore on PostgreSQL, for the deployment.

import type { Database } from "../database/database.js";
import { pageOffset, type Page, type PageRequest } from "../shared/input.js";
import type { NewReport, Report } from "./report.model.js";
import type { ReportStore } from "./report.store.js";

export class PostgresReportStore implements ReportStore {
  constructor(private readonly db: Database) {}

  add(report: NewReport, groupId: number | null): Promise<Report> {
    return this.db.use(async (db) => {
      const { rows } = await db.query<{ id: number }>(
        `INSERT INTO travel_planner.problem_reports
           (plan_id, group_id, reporter_id, created_at, body)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [
          report.planId,
          groupId,
          report.reporterId,
          report.createdAt,
          JSON.stringify(report),
        ],
      );
      return { id: rows[0]!.id, ...report };
    });
  }

  ofPlan(planId: number, page: PageRequest): Promise<Page<Report>> {
    return this.list("plan_id = $1", planId, page);
  }

  ofGroup(groupId: number, page: PageRequest): Promise<Page<Report>> {
    return this.list("group_id = $1", groupId, page);
  }

  // The condition is one of the two above, never text from a request.
  private list(
    condition: "plan_id = $1" | "group_id = $1",
    id: number,
    page: PageRequest,
  ): Promise<Page<Report>> {
    return this.db.use(async (db) => {
      const count = await db.query<{ total: unknown }>(
        `SELECT count(*) AS total FROM travel_planner.problem_reports
         WHERE ${condition}`,
        [id],
      );
      const { rows } = await db.query<{ id: number; body: NewReport }>(
        `SELECT id, body FROM travel_planner.problem_reports
         WHERE ${condition} ORDER BY id DESC LIMIT $2 OFFSET $3`,
        [id, page.pageSize, pageOffset(page)],
      );
      return {
        items: rows.map((row) => ({ id: row.id, ...row.body })),
        total: Number(count.rows[0]!.total),
      };
    });
  }
}
