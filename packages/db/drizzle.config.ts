import type { Config } from "drizzle-kit";

// packages/db/.env is a symlink → root .env (created by pnpm dev:setup).
// drizzle-kit auto-loads .env from its cwd — no dotenv workaround needed.
//
// DATABASE_DIRECT_URL is the direct Postgres connection (port 5432),
// required for migrations because drizzle-kit uses session-level
// features (SET, advisory locks) that break on pgBouncer transaction mode.
// Falls back to DATABASE_URL for local dev where both point to localhost.

export default {
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: (process.env.DATABASE_DIRECT_URL ?? process.env.DATABASE_URL)!,
  },
} satisfies Config;
