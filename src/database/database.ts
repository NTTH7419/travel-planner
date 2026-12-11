import { readFile } from "node:fs/promises";
import { Pool } from "pg";

export interface SqlSession {
  query<Row extends object = Record<string, unknown>>(
    sql: string,
    values?: unknown[],
  ): Promise<{ rows: Row[] }>;
  execute(sql: string): Promise<void>;
}

// Every transaction stays on one checked-out connection, including its locks.
export async function transaction<T>(
  db: SqlSession,
  work: () => Promise<T>,
): Promise<T> {
  await db.execute("BEGIN");
  try {
    const result = await work();
    await db.execute("COMMIT");
    return result;
  } catch (error) {
    await db.execute("ROLLBACK");
    throw error;
  }
}

// Credentials come only from the invoking process; this never loads .env.
export async function withDatabase<T>(
  work: (db: SqlSession) => Promise<T>,
): Promise<T> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString)
    throw new Error("DATABASE_URL must be set by the caller");
  const url = new URL(connectionString);
  // Prevent connection-string SSL flags from overriding certificate validation.
  for (const key of url.searchParams.keys()) {
    if (key.startsWith("ssl"))
      throw new Error("Configure TLS with DATABASE_SSL and DATABASE_CA_FILE");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const disableTls = process.env.DATABASE_SSL === "disable";
  if (disableTls && !local)
    throw new Error("TLS can only be disabled on loopback");
  const caFile = process.env.DATABASE_CA_FILE;
  const pool = new Pool({
    connectionString,
    max: 1,
    connectionTimeoutMillis: 10_000,
    ssl: disableTls
      ? false
      : {
          rejectUnauthorized: true,
          ...(caFile ? { ca: await readFile(caFile, "utf8") } : {}),
        },
  });
  try {
    const client = await pool.connect();
    try {
      return await work({
        query: async <Row extends object>(sql: string, values?: unknown[]) => {
          const result = await client.query<Row>(sql, values);
          return { rows: result.rows };
        },
        execute: async (sql) => {
          await client.query(sql);
        },
      });
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}
