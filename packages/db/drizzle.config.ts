import type { Config } from "drizzle-kit";

// packages/db/.env is a symlink → root .env (created by pnpm dev:setup).
// drizzle-kit auto-loads .env from its cwd — no dotenv workaround needed.

export default {
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
} satisfies Config;
