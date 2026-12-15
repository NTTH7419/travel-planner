// The planning store suite on PostgreSQL, with only the rights the API's
// login has. PGlite is an embedded PostgreSQL, so this stays offline.

import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll } from "vitest";
import {
  transaction,
  type Database,
  type SqlSession,
} from "../src/database/database.js";
import { migrate } from "../src/database/migrations.js";
import { PostgresPlanningStore } from "../src/plans/planning.postgres.js";
import { planningStoreSuite } from "./planning-store.suite.js";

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

planningStoreSuite("planning store on PostgreSQL", async () => {
  await session.execute(
    `RESET ROLE;
     TRUNCATE travel_planner.planning_runs, travel_planner.planning_run_events,
       travel_planner.planning_proposals, travel_planner.planning_plans
       RESTART IDENTITY;
     SET ROLE ${API_ROLE};`,
  );
  let now = new Date(0);
  return {
    store: new PostgresPlanningStore(database, () => now),
    setNow: (text: string) => {
      now = new Date(text);
    },
  };
});
