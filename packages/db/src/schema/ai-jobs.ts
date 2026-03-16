// ai-jobs.ts
//
// Tracks the lifecycle of a background AI analysis job. Used when analysis
// is dispatched to Anthropic's Message Batches API (which has no timeout but
// processes asynchronously). Results are cached in contract_ai_analyses once
// the batch completes.
//
// This table coordinates:
//   - Dispatch: route creates a job row when submitting a batch
//   - Polling: client polls GET /api/ai/jobs/[jobId], endpoint checks Anthropic
//   - Deduplication: prevents duplicate batches for the same analysis
//   - Latency tracking: wall clock, Anthropic processing time, queue delay
//   - Fallback decision: metrics feed the "switch to Fly.io?" dashboard
//
// Job lifecycle:
//   pending → processing → complete | failed | expired
//
// The same table works for both the Batch API and a future Fly.io worker
// fallback — only the dispatch mechanism changes, not the polling or tracking.

import {
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { contracts } from "./contracts";
import type { RedlineParty } from "@pact/types";
import type { AiFeatureType } from "./contract-ai-analyses";

export const aiJobs = pgTable("ai_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),

  // The contract being analyzed.
  contractId: uuid("contract_id")
    .notNull()
    .references(() => contracts.id, { onDelete: "cascade" }),

  // Content hash at time of dispatch. Used as cache key for results.
  docVersion: text("doc_version").notNull(),

  // Text-only content hash. Needed when the polling endpoint caches results
  // via cacheAnalysis() — avoids re-fetching the Yjs doc just to compute it.
  textHash: text("text_hash").notNull(),

  // Which party's perspective.
  party: text("party").notNull().$type<RedlineParty>(),

  // Which features this job is processing (e.g., ["review"]).
  features: jsonb("features").notNull().$type<AiFeatureType[]>(),

  // ── Job lifecycle ───────────────────────────────────────────────
  //   pending:    batch submitted to Anthropic, not yet started
  //   processing: Anthropic is actively processing the batch
  //   complete:   results cached, job finished successfully
  //   failed:     error (Anthropic, validation, or stale timeout)
  //   expired:    Anthropic's 24-hour batch window elapsed
  status: text("status").notNull().default("pending")
    .$type<"pending" | "processing" | "complete" | "failed" | "expired">(),

  // Human-readable error message. Null on success.
  error: text("error"),

  // Per-feature error details for partial failures.
  featureErrors: jsonb("feature_errors").$type<{
    feature: string;
    error: string;
    code?: number;
  }[]>(),

  // Audit trail: userId who triggered the analysis.
  triggeredBy: text("triggered_by").notNull(),

  // ── Anthropic Batch API fields ──────────────────────────────────
  // The batch ID returned by Anthropic (e.g., "msgbatch_01Hk...").
  anthropicBatchId: text("anthropic_batch_id"),

  // Anthropic's own timestamps (from their response, their clock).
  // Used to compute Anthropic processing time vs queue delay.
  anthropicCreatedAt: timestamp("anthropic_created_at", { withTimezone: true }),
  anthropicEndedAt: timestamp("anthropic_ended_at", { withTimezone: true }),

  // ── Latency tracking ───────────────────────────────────────────
  // Wall clock: total time from user click to results delivered.
  // Computed as: completedAt - createdAt (our clock).
  wallClockMs: integer("wall_clock_ms"),

  // Anthropic processing time: how long Anthropic actually spent.
  // Computed as: anthropicEndedAt - anthropicCreatedAt (their clock).
  anthropicProcessingMs: integer("anthropic_processing_ms"),

  // ── Token usage (from batch result) ────────────────────────────
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),

  // ── Timestamps (our clock) ─────────────────────────────────────
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  // Fast lookup by contractId (for active-job endpoint).
  index("idx_ai_jobs_contract").on(table.contractId),

  // Polling: look up job by ID + status (avoids full scan).
  index("idx_ai_jobs_poll").on(table.id, table.status),

  // Latency dashboards: find completed/expired jobs in a date range.
  index("idx_ai_jobs_latency").on(table.status, table.createdAt),

  // Deduplication: find pending/processing jobs for same analysis.
  index("idx_ai_jobs_dedup").on(
    table.contractId,
    table.docVersion,
    table.party,
    table.status,
  ),
]);

export const aiJobsRelations = relations(aiJobs, ({ one }) => ({
  contract: one(contracts, {
    fields: [aiJobs.contractId],
    references: [contracts.id],
  }),
}));
