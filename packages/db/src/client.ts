import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema/index";

// Fail fast at startup rather than getting a cryptic error on the first query.
if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL environment variable is required");
}

// A connection pool reuses TCP connections to Postgres instead of
// opening a new one per query (which is slow and exhausts Postgres
// connections quickly under load).
// - max: 10 keeps us well under Postgres's default max_connections (100)
//   even with multiple Next.js server instances running simultaneously.
// - idleTimeoutMillis: close connections that sit unused for 30 s so
//   we don't hold open connections we aren't using.
// - connectionTimeoutMillis: surface "Postgres is unreachable" errors
//   quickly instead of hanging forever.
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

// drizzle() wraps the pool with a type-safe query builder.
// Passing `schema` enables the relational query API:
//   db.query.contracts.findMany({ where: eq(contracts.orgId, id) })
export const db = drizzle(pool, { schema });
export type Database = typeof db;
