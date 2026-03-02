import type { Config } from "drizzle-kit";
import { config } from "dotenv";
import { resolve } from "path";

// drizzle-kit runs from packages/db/ — load the root .env explicitly
// so DATABASE_URL is available whether invoked via setup script or directly.
config({ path: resolve(__dirname, "../../.env") });

export default {
  schema: "./src/schema/index.ts",
  out: "./migrations",
  dialect: "postgresql",
  dbCredentials: {
    url: process.env.DATABASE_URL!,
  },
} satisfies Config;
