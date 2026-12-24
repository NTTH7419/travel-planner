// ReportStore in memory and on PostgreSQL, with only the rights the API's
// login has. PGlite is an embedded PostgreSQL, so this stays offline.

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  transaction,
  type Database,
  type SqlSession,
} from "../src/database/database.js";
import { migrate } from "../src/database/migrations.js";
import type { NewReport } from "../src/reports/report.model.js";
import { PostgresReportStore } from "../src/reports/report.postgres.js";
import { MemoryReportStore } from "../src/reports/report.store.js";

const API_ROLE = "travel_planner_api";
const postgres = new PGlite();
const session: SqlSession = {
  query: async <Row extends object>(sql: string, values?: unknown[]) => ({
    rows: (await postgres.query<Row>(sql, values)).rows,
  }),
  execute: async (sql) => {
    await postgres.exec(sql);
  },
};

// PGlite has one connection, so work takes turns on it.
let turn: Promise<unknown> = Promise.resolve();
const database: Database = {
  use: (work) => {
    const result = turn.then(() => work(session));
    turn = result.catch(() => undefined);
    return result;
  },
  transaction: (work) => database.use((db) => transaction(db, () => work(db))),
};

beforeAll(async () => {
  await session.execute(`CREATE ROLE ${API_ROLE}`);
  await migrate(session);
  await session.execute(`GRANT USAGE ON SCHEMA travel_planner TO ${API_ROLE}`);
}, 120_000);

afterAll(() => postgres.close());

const report = (
  planId: number,
  change: Partial<NewReport> = {},
): NewReport => ({
  planId,
  planRevision: 1,
  stop: 0,
  placeId: "p003",
  startsAt: "2026-12-15T02:30:00.000Z",
  reason: "closed",
  note: null,
  reporterId: 2,
  createdAt: "2026-12-15T03:05:00.000Z",
  runId: null,
  ...change,
});

describe.each([
  ["in memory", async () => new MemoryReportStore()],
  [
    "on PostgreSQL",
    async () => {
      await session.execute(
        `INSERT INTO travel_planner.planning_plans (owner_id, status, body)
         VALUES (1, 'saved', '{}'), (1, 'saved', '{}');
         SET ROLE ${API_ROLE};`,
      );
      return new PostgresReportStore(database);
    },
  ],
])("report store %s", (_name, start) => {
  it("lists a plan's and a group's reports, newest first", async () => {
    const store = await start();
    const first = await store.add(report(1, { note: "Shut." }), 5);
    const personal = await store.add(report(2, { runId: 9 }), null);
    const last = await store.add(report(1, { reason: "too-far" }), 5);
    const page = { page: 1, pageSize: 20 };

    expect(first).toEqual({ id: first.id, ...report(1, { note: "Shut." }) });
    expect(await store.ofPlan(1, page)).toEqual({
      items: [last, first],
      total: 2,
    });
    expect(await store.ofPlan(2, page)).toEqual({
      items: [personal],
      total: 1,
    });
    expect(await store.ofGroup(5, { page: 2, pageSize: 1 })).toEqual({
      items: [first],
      total: 2,
    });
    expect(await store.ofGroup(6, page)).toEqual({ items: [], total: 0 });
  });
});
