import { readFile } from "node:fs/promises";
import { Pool, type PoolClient, type PoolConfig } from "pg";
import { SUPABASE_CA } from "./supabase-ca.js";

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

// What a store needs: one connection at a time, or one transaction.
export interface Database {
  use<T>(work: (db: SqlSession) => Promise<T>): Promise<T>;
  transaction<T>(work: (db: SqlSession) => Promise<T>): Promise<T>;
}

// Credentials come only from the calling process; this never loads .env.
async function connection(env: NodeJS.ProcessEnv): Promise<PoolConfig> {
  const connectionString = env.DATABASE_URL;
  if (!connectionString)
    throw new Error("DATABASE_URL must be set by the caller");
  const url = new URL(connectionString);
  // Prevent connection-string SSL flags from overriding certificate validation.
  for (const key of url.searchParams.keys()) {
    if (key.startsWith("ssl"))
      throw new Error("Configure TLS with DATABASE_SSL and DATABASE_CA_FILE");
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const disableTls = env.DATABASE_SSL === "disable";
  if (disableTls && !local)
    throw new Error("TLS can only be disabled on loopback");
  return {
    connectionString,
    connectionTimeoutMillis: 10_000,
    ssl: disableTls
      ? false
      : { rejectUnauthorized: true, ...(await trustedCa(url, env)) },
  };
}

// Supabase signs its database certificates with its own authority, which
// Node.js does not know.
async function trustedCa(
  url: URL,
  env: NodeJS.ProcessEnv,
): Promise<{ ca?: string }> {
  if (env.DATABASE_CA_FILE)
    return { ca: await readFile(env.DATABASE_CA_FILE, "utf8") };
  return url.hostname.endsWith(".supabase.com") ? { ca: SUPABASE_CA } : {};
}

function session(client: PoolClient): SqlSession {
  return {
    query: async <Row extends object>(sql: string, values?: unknown[]) => {
      const result = await client.query<Row>(sql, values);
      return { rows: result.rows };
    },
    execute: async (sql) => {
      await client.query(sql);
    },
  };
}

async function withClient<T>(
  pool: Pool,
  work: (db: SqlSession) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    return await work(session(client));
  } finally {
    client.release();
  }
}

// One connection for one administrative command.
export async function withDatabase<T>(
  work: (db: SqlSession) => Promise<T>,
): Promise<T> {
  const pool = new Pool({ ...(await connection(process.env)), max: 1 });
  try {
    return await withClient(pool, work);
  } finally {
    await pool.end();
  }
}

// The connections a running API shares. It connects on the first query, so a
// deployment without a database still starts and serves the rest.
export function pooledDatabase(
  env: NodeJS.ProcessEnv,
  onIdleError: (error: Error) => void,
): Database {
  let pool: Promise<Pool> | undefined;
  const open = async () => {
    const created = new Pool({
      ...(await connection(env)),
      max: 5,
      idleTimeoutMillis: 10_000,
    });
    // Without a listener, a dropped idle connection would end the process.
    created.on("error", onIdleError);
    return created;
  };
  const use = async <T>(work: (db: SqlSession) => Promise<T>) => {
    pool ??= open();
    return withClient(await pool, work);
  };
  return {
    use,
    transaction: (work) => use((db) => transaction(db, () => work(db))),
  };
}

// Money and counts arrive as text or bigint, because they can pass 32 bits.
export function safeInteger(value: unknown): number {
  const number = Number(value);
  if (value === null || !Number.isSafeInteger(number))
    throw new Error("The database returned an unsafe integer");
  return number;
}
