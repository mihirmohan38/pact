// Public API for the @pact/db package.
// All other apps and packages import from here — never directly from submodules.
//
//   import { db, contracts, user } from "@pact/db"

// The Drizzle db client and its TypeScript type.
export { db } from "./client";
export type { Database } from "./client";

// All Drizzle table definitions (used for queries and inserts).
// Also re-exports the TypeScript types inferred from each table.
export * from "./schema/index";

// Test utilities: truncateTables, truncateAllTables, runMigrations.
// These are no-ops in production — only used by integration test setup files.
export * from "./test-helpers";
