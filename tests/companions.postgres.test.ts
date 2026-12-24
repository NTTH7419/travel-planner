// The same contract on PostgreSQL, through the app the deployment runs.

import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll } from "vitest";
import {
  transaction,
  type Database,
  type SqlSession,
} from "../src/database/database.js";
import { migrate } from "../src/database/migrations.js";
import { createDeployedApp } from "../src/deployed-app.js";
import { importCatalog } from "../src/places/catalog.importer.js";
import { companionsSuite } from "./companions.suite.js";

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
  await session.execute(
    `GRANT USAGE ON SCHEMA travel_planner TO ${login};
     GRANT SELECT ON travel_planner.dataset_versions, travel_planner.places TO ${login};`,
  );
  // A profile change needs an active catalog release.
  const dataDir = fileURLToPath(new URL("../data/", import.meta.url));
  await importCatalog(session, dataDir, { activate: true });
}, 120_000);
afterAll(() => postgres.close());

companionsSuite("companions on PostgreSQL", async (model) => {
  await session.execute(
    "RESET ROLE; TRUNCATE travel_planner.users, travel_planner.companion_events RESTART IDENTITY CASCADE",
  );
  // In this order, so that "user-1" has the ID 1.
  for (const suffix of ["1", "2", "3", "4", "5"])
    await session.query(
      "INSERT INTO travel_planner.users (auth_subject) VALUES ($1)",
      [subject(suffix)],
    );
  await session.execute(
    "INSERT INTO travel_planner.account_roles (user_id, role) VALUES (4, 'business'), (5, 'admin')",
  );
  await session.execute(`SET ROLE ${login}`);
  return createDeployedApp({
    database,
    model,
    verifyToken: (token) => {
      const suffix = /^user-([1-5])$/.exec(token)?.[1];
      return Promise.resolve(
        suffix === undefined ? undefined : subject(suffix),
      );
    },
  });
});
