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
export * from "./contract-accesses"; // Phase 5: per-person invite rows
export * from "./invite-tokens";     // Phase 5: one-time magic link tokens
export * from "./comments";
export * from "./redlines";
export * from "./sharing";
export * from "./snapshots";
export * from "./ai";
export * from "./contract-ai-analyses"; // AI analysis cache (per-feature, per-party)
export * from "./ai-jobs";              // Background AI job tracking (batch API)
export * from "./audit";
export * from "./waitlist";
export * from "./founding-users"; // Landing-page early-access cohort (free year for feedback)
