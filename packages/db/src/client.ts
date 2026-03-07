import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema/index";

// Lazy singleton: the pool and drizzle instance are created on first
// access rather than at import time. This prevents Next.js builds from
// crashing during "Collecting page data" when DATABASE_URL isn't set
// (Vercel runs a lightweight import scan that doesn't need a real DB).
let _db: ReturnType<typeof drizzle<typeof schema>> | undefined;

function createDb() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL environment variable is required");
  }

  // max: 1 — on Vercel each serverless invocation is short-lived and
  // isolated, so local pooling is wasteful. The real pooling happens at
  // Supabase's pgBouncer (transaction mode, port 6543). Locally this
  // still works fine since each dev server is a single long-lived process.
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    max: 1,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  return drizzle(pool, { schema });
}

// Proxy that forwards all property access to the lazily-created
// drizzle instance. Callers use `db.query.…` / `db.select(…)` as
// usual — the pool is only opened when the first real call happens.
export const db = new Proxy({} as ReturnType<typeof drizzle<typeof schema>>, {
  get(_target, prop, receiver) {
    if (!_db) {
      _db = createDb();
    }
    return Reflect.get(_db, prop, receiver);
  },
});

export type Database = typeof db;
