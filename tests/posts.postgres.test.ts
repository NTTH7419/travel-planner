import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll } from "vitest";
import {
  transaction,
  type Database,
  type SqlSession,
} from "../src/database/database.js";
import { migrate } from "../src/database/migrations.js";
import { createDeployedApp } from "../src/deployed-app.js";
import { postsSuite } from "./posts.suite.js";

const postgres = new PGlite();
const login = "travel_planner_api";
const subject = (suffix: string) =>
  `00000000-0000-4000-8000-00000000000${suffix}`;
const session: SqlSession = {
  query: async <Row extends object>(sql: string, values?: unknown[]) => ({
    rows: (await postgres.query<Row>(sql, values)).rows,
  }),
  execute: async (sql) => {
    await postgres.exec(sql);
  },
};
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
  await session.execute(`CREATE ROLE ${login}`);
  await migrate(session);
  await session.execute(`GRANT USAGE ON SCHEMA travel_planner TO ${login}`);
});
afterAll(() => postgres.close());

postsSuite("community posts on PostgreSQL", async () => {
  await session.execute(
    "RESET ROLE; TRUNCATE travel_planner.users RESTART IDENTITY CASCADE",
  );
  await session.query(
    `WITH accounts AS (
       INSERT INTO travel_planner.users (auth_subject) VALUES ($1), ($2)
       RETURNING id, auth_subject
     )
     INSERT INTO travel_planner.account_roles (user_id, role)
     SELECT id, CASE WHEN auth_subject = $1 THEN 'business' ELSE 'admin' END FROM accounts`,
    [subject("4"), subject("5")],
  );
  await session.execute(`SET ROLE ${login}`);
  return createDeployedApp({
    database,
    verifyToken: (token) => {
      const suffix = /^user-([1-5])$/.exec(token)?.[1];
      return Promise.resolve(
        suffix === undefined ? undefined : subject(suffix),
      );
    },
  });
});
