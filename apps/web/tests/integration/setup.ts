// Global setup for integration tests — runs once before the suite.
// Requires DATABASE_URL pointing to the pact_test database.
import { runMigrations } from "@pact/db";

export async function setup() {
  if (!process.env.DATABASE_URL?.includes("pact_test")) {
    throw new Error(
      "Integration tests require DATABASE_URL to point to the pact_test database. " +
        `Got: ${process.env.DATABASE_URL}`
    );
  }
  await runMigrations();
}
