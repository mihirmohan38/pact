// contract-ai-analyses.ts
//
// Cache table for AI analysis results. Each row stores the validated output
// of a single AI feature run (e.g. triage, risk, obligations) for a specific
// document version.
//
// Cache key: (contractId, docVersion, feature, party)
//
// Why `party` is in the cache key:
//   The extraction includes internal comments, which differ per party.
//   An internal user's analysis includes their team's comments as context,
//   while the counterparty's analysis includes the counterparty's comments.
//   Same document, different inputs → different results → cached separately.
//
// Why `docVersion` (content hash) instead of a sequential version number:
//   The hash includes both Tiptap JSON content AND redline statuses. This means
//   accepting a redline invalidates the cache even if the document text hasn't
//   changed yet — the triage categories shift when a "pending" change becomes
//   "accepted". No explicit invalidation is needed; the hash changes naturally.
//
// Old rows are never deleted — they remain for historical analytics and cost
// tracking. Only the latest docVersion is served; older versions are ignored
// on cache lookup. A future cleanup job can prune stale rows if table size
// becomes a concern.

import {
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { contracts } from "./contracts";
import type { RedlineParty } from "@pact/types";

// ─── Analysis Type ──────────────────────────────────────────────────────────────
// 'full' = standard whole-document review (the only type before delta reviews).
// 'delta' = incremental review of changes since a baseline date.
export const analysisTypeEnum = pgEnum("analysis_type", ["full", "delta"]);

// ─── Feature Types ──────────────────────────────────────────────────────────────
// The set of AI features that can be run. Each feature has its own prompt,
// Zod schema, and cached result. New features are added here and in the
// schema registry (apps/web/lib/ai/schemas.ts).

export const AI_FEATURE_TYPES = [
  "triage", // F1: Redline triage — classify each change as needsReview/standard/cosmetic
  "risk", // F2: Clause-by-clause risk breakdown
  "one_sided", // F3: One-sided language detection
  "missing", // F4: Missing clause detection
  "obligations", // F6: Obligation extraction
  "contradictions", // F7: Internal contradiction detection
  "translation", // F5: Plain English translation (per-clause, cached by clause hash)
  "review", // F8: Combined contract review — risk, one-sided, missing, acceptable clauses
  "pre_signing", // F9: Pre-signing checks — blank fields, missing exhibits, execution status, consistency
] as const;
export type AiFeatureType = (typeof AI_FEATURE_TYPES)[number];

// ─── Table ──────────────────────────────────────────────────────────────────────

export const contractAiAnalyses = pgTable(
  "contract_ai_analyses",
  {
    id: uuid("id").primaryKey().defaultRandom(),

    // The contract this analysis belongs to. Cascade delete: if the contract
    // is removed, all its analysis cache rows go with it.
    contractId: uuid("contract_id")
      .notNull()
      .references(() => contracts.id, { onDelete: "cascade" }),

    // SHA-256 content hash of (Tiptap JSON + redline statuses), truncated to
    // 16 hex chars. Changes when any text is edited or any redline is
    // accepted/rejected. See apps/web/lib/ai/hash.ts.
    docVersion: text("doc_version").notNull(),

    // Which AI feature produced this result. Typed as AiFeatureType for
    // compile-time safety. Stored as plain text in Postgres (no ENUM — easier
    // to migrate when new features are added).
    feature: text("feature").notNull().$type<AiFeatureType>(),

    // Which party's perspective this analysis was computed from. Different
    // parties see different internal comments, producing different analysis.
    party: text("party").notNull().$type<RedlineParty>(),

    // The Zod-validated JSON result for this feature. Shape depends on the
    // feature type — see apps/web/lib/ai/schemas.ts for per-feature schemas.
    result: jsonb("result").notNull(),

    // The Claude model ID used for this analysis (e.g. "claude-sonnet-4-6").
    // Recorded for cost tracking and quality comparison across model versions.
    model: text("model").notNull(),

    // Token counts from the Claude API response — used for cost tracking
    // and anomaly detection (unexpectedly large documents eating tokens).
    inputTokens: integer("input_tokens").notNull(),
    outputTokens: integer("output_tokens").notNull(),

    // Wall-clock time in milliseconds from sending the request to receiving
    // the complete response. Includes network latency + model inference time.
    durationMs: integer("duration_ms").notNull(),

    // The userId who triggered this analysis run. Used for audit trail and
    // per-user rate limiting.
    triggeredBy: text("triggered_by").notNull(),

    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),

    // Text-only content hash for staleness detection. Computed from
    // extractTextContent() — ignores marks, formatting, Yjs internals.
    // When textHash matches the current document, results are still relevant
    // even if docVersion (full JSON hash) has changed.
    // Nullable because legacy rows pre-dating this column won't have it.
    textHash: text("text_hash"),

    // Per-finding user actions keyed by composite key: "{source}:{anchorId}"
    // (e.g. "review:¶7", "pre_signing:¶22").
    //
    // v2 shape: { [compositeKey: string]: { action: "dismissed" | "applied" | "accepted_risk"; note?: string } }
    //
    // Composite keys prevent collision when a pre-signing alert and a review
    // finding reference the same paragraph. The runtime normalizer in
    // walkthrough.ts handles legacy v1 rows (bare string values, non-prefixed keys).
    //
    // Lives on the analysis row because actions are tightly coupled to a
    // specific analysis result — meaningless without it. On re-analysis,
    // the new row starts with null (clean slate) automatically.
    findingActions: jsonb("finding_actions").$type<
      Record<string, { action: string; note?: string } | string>
    >(),

    // ─── Delta Review Columns (v2.5a) ───────────────────────────────────────────
    // Whether this is a full whole-document review or a delta (incremental)
    // review of changes since baselineDate. Defaults to 'full' so existing
    // rows are backwards-compatible.
    analysisType: analysisTypeEnum("analysis_type").notNull().default("full"),

    // For delta reviews: the point-in-time baseline. Changes after this date
    // are the delta being reviewed. Null for full reviews or party-only deltas
    // that don't use a time-based baseline.
    baselineDate: timestamp("baseline_date", { withTimezone: true }),

    // For delta reviews: which party's changes to focus on.
    // 'counterparty' = review only counterparty changes (most common).
    // 'internal' = review only internal changes.
    // null = review all changes (full review, or delta without party filter).
    partyFilter: text("party_filter").$type<"counterparty" | "internal" | null>(),

    // Summary statistics for the delta being reviewed. Computed during
    // extraction and stored for display in the UI history list.
    // Shape: { redlinesAdded: number, commentsAdded: number, wordsChanged: number }
    changeSummary: jsonb("change_summary").$type<{
      redlinesAdded: number;
      commentsAdded: number;
      wordsChanged: number;
    }>(),
  },
  (table) => [
    // Dedup index — replaces the old unique constraint (uq_ai_analysis).
    // Delta reviews can produce multiple rows for the same (contract, version,
    // feature, party) tuple, so uniqueness is no longer enforced. This index
    // still supports fast cache lookups for full reviews.
    index("idx_ai_analyses_dedup").on(
      table.contractId,
      table.docVersion,
      table.feature,
      table.party
    ),

    // Fast lookup: "get all analyses for this contract" (dashboard, admin views).
    index("idx_ai_analyses_contract").on(table.contractId),

    // Fast lookup: "get cached results for this document version" — the primary
    // cache read path. Covers the WHERE clause in getCachedAnalyses().
    index("idx_ai_analyses_lookup").on(table.contractId, table.docVersion),

    // Staleness fallback + history listing: find analyses for (contractId,
    // feature, party) ordered by createdAt. Used for both:
    //   1. Staleness fallback — latest result when exact docVersion misses
    //   2. Review history — chronological list of all reviews for delta UI
    index("idx_ai_analyses_staleness").on(
      table.contractId,
      table.feature,
      table.party,
      table.createdAt
    ),
  ]
);

// ─── Relations ──────────────────────────────────────────────────────────────────

export const contractAiAnalysesRelations = relations(
  contractAiAnalyses,
  ({ one }) => ({
    contract: one(contracts, {
      fields: [contractAiAnalyses.contractId],
      references: [contracts.id],
    }),
  })
);
