import { sql } from "drizzle-orm";
import { db } from "./client";

// Tables in dependency order — truncate leaves first, referenced tables last
const ALL_TABLES = [
  "clause_embeddings",
  "negotiation_records",
  "audit_logs",
  "snapshots",
  "external_links",
  "comment_threads",
  "comment_group_members",
  "comments",
  "redlines",
  "invite_tokens",
  "contract_accesses",
  "contracts",
  "invitation",
  "member",
  "organization",
  "verification",
  "account",
  "session",
  "user",
] as const;

type TableName = (typeof ALL_TABLES)[number];

/**
 * Truncate one or more tables and restart their identity sequences.
 * Call in beforeEach for integration tests.
 *
 * @example
 * beforeEach(() => truncateTables(['contracts', 'comments']))
 */
export async function truncateTables(tables: TableName[]): Promise<void> {
  if (tables.length === 0) return;
  const tableList = tables.map((t) => `"${t}"`).join(", ");
  await db.execute(
    sql.raw(`TRUNCATE TABLE ${tableList} RESTART IDENTITY CASCADE`)
  );
}

/**
 * Truncate ALL tables. Use with care — wipes entire test DB.
 */
export async function truncateAllTables(): Promise<void> {
  await truncateTables([...ALL_TABLES]);
}

/**
 * Run pending migrations against the current DATABASE_URL.
 * Call once in global test setup.
 */
export async function runMigrations(): Promise<void> {
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  await migrate(db, { migrationsFolder: "./migrations" });
}
