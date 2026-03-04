// Single barrel export for the entire Drizzle schema.
// Import order doesn't matter — Drizzle resolves FK references lazily.
//
// When you add a new schema file:
//   1. Create packages/db/src/schema/your-table.ts
//   2. Add `export * from "./your-table"` here
//   3. Run `pnpm db:generate` to create the migration SQL
//   4. Run `pnpm db:migrate` to apply it
export * from "./auth";
export * from "./contracts"; // includes contractDocuments
export * from "./comments";
export * from "./redlines";
export * from "./sharing";
export * from "./snapshots";
export * from "./ai";
export * from "./audit";
export * from "./waitlist";
