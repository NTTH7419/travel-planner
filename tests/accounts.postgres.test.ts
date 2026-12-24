// The same behaviour as accounts.test.ts, on PostgreSQL and through the app
// the deployment runs. PGlite is an embedded PostgreSQL, so this stays offline.

import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  transaction,
  type Database,
  type SqlSession,
} from "../src/database/database.js";
import { migrate } from "../src/database/migrations.js";
import { createDeployedApp } from "../src/deployed-app.js";
import { importCatalog } from "../src/places/catalog.importer.js";
import { accountsSuite, ORIGIN } from "./accounts.suite.js";
import { yourPlacesSuite } from "./your-places.suite.js";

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

// "user-1" to "user-3" stand for three Supabase accounts.
const verifyToken = (token: string) =>
  Promise.resolve(
    /^user-[123]$/.test(token)
      ? `00000000-0000-4000-8000-00000000000${token.at(-1)}`
      : undefined,
  );

beforeAll(async () => {
  // The login exists before the migration, as on the real database.
  await session.execute(`CREATE ROLE ${API_ROLE}`);
  await migrate(session);
  await session.execute(
    `GRANT USAGE ON SCHEMA travel_planner TO ${API_ROLE};
     GRANT SELECT ON travel_planner.dataset_versions, travel_planner.places,
       travel_planner.place_opening_periods, travel_planner.place_interests,
       travel_planner.place_sources, travel_planner.menu_items, travel_planner.place_photos,
       travel_planner.commons_place_photos TO ${API_ROLE};`,
  );
  await importCatalog(
    session,
    fileURLToPath(new URL("../data/", import.meta.url)),
    { activate: true },
  );
}, 120_000);

afterAll(() => postgres.close());

async function start() {
  // Empty tables for each test, then only the rights the API really has.
  await session.execute(
    `RESET ROLE;
     TRUNCATE travel_planner.users RESTART IDENTITY CASCADE;
     SET ROLE ${API_ROLE};`,
  );
  let now = new Date(0);
  return {
    app: createDeployedApp({
      database,
      verifyToken,
      now: () => now,
      publicOrigin: ORIGIN,
    }),
    setNow: (text: string) => {
      now = new Date(text);
    },
  };
}

accountsSuite("accounts on PostgreSQL", start);
yourPlacesSuite("your places on PostgreSQL", start);

describe("signing in on PostgreSQL", () => {
  it("reads the operator's assignments with a read-only API login", async () => {
    const { app } = await start();
    const read = async (token: string) => {
      const response = await app.inject({
        url: "/v1/me/role",
        headers: { authorization: `Bearer ${token}` },
      });
      expect(response.statusCode).toBe(200);
      return response.json().role;
    };
    try {
      expect(await read("user-2")).toBe("member");
      expect(await read("user-1")).toBe("member");
      await session.execute("RESET ROLE");
      await session.execute(`INSERT INTO travel_planner.account_roles (user_id, role)
        SELECT id, CASE WHEN auth_subject = '00000000-0000-4000-8000-000000000001' THEN 'admin' ELSE 'business' END
        FROM travel_planner.users`);
      await session.execute(`SET ROLE ${API_ROLE}`);
      expect(await read("user-1")).toBe("admin");
      expect(await read("user-2")).toBe("business");
      expect(await read("user-3")).toBe("member");
      for (const statement of [
        "INSERT INTO travel_planner.account_roles VALUES (3, 'admin')",
        "UPDATE travel_planner.account_roles SET role = 'admin'",
        "DELETE FROM travel_planner.account_roles",
      ]) {
        await expect(session.execute(statement)).rejects.toThrow(
          "permission denied",
        );
      }
    } finally {
      await app.close();
    }
  });

  it("creates one user for a new account, however many requests arrive", async () => {
    const { app } = await start();
    const read = () =>
      app.inject({
        url: "/v1/me",
        headers: { authorization: "Bearer user-2" },
      });
    const profiles = (await Promise.all([read(), read(), read()])).map(
      (response) => response.json(),
    );
    for (const profile of profiles)
      expect(profile).toEqual({
        id: profiles[0].id,
        displayName: `User ${profiles[0].id}`,
        interests: [],
        visitedPlaceIds: [],
      });
  });

  it("keeps the data for the next app instance", async () => {
    const { app } = await start();
    const headers = { authorization: "Bearer user-1" };
    await app.inject({
      method: "PATCH",
      url: "/v1/me",
      headers,
      payload: JSON.stringify({ displayName: "An" }),
    });
    const restarted = createDeployedApp({ database, verifyToken });
    const profile = await restarted.inject({ url: "/v1/me", headers });
    expect(profile.json().displayName).toBe("An");
  });

  it("gives the API no right to delete accounts, groups or trips", async () => {
    await start();
    for (const table of ["users", "groups", "group_members", "trips"])
      await expect(
        session.query(`DELETE FROM travel_planner.${table}`),
      ).rejects.toThrow("permission denied");
  });
});
