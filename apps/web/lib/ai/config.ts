// apps/web/lib/ai/config.ts
//
// Configuration for the AI analysis pipeline. All tunable parameters
// live here — no magic numbers in prompt files or route handlers.
//
// Delivery model:
//   v1: Simple JSON response (POST returns full result when all features complete).
//   Future: SSE streaming for progressive results as each feature completes.
//   The pipeline architecture (parallel feature calls, Promise.allSettled)
//   already supports streaming — only the API route delivery needs to change.
//   When we switch to SSE, add an async generator wrapper around analyzeContract()
//   and change the route to use ReadableStream with event: lines.

import type { AiFeatureType } from "@pact/db";

// ─── Model Selection ────────────────────────────────────────────────────────────
// Optimized for speed + quality. Sonnet is the default for analysis tasks;
// Haiku for simple transforms where latency matters more than depth.
//
// These are configurable per feature so we can A/B test model versions
// or upgrade individual features without touching others.

export const AI_MODELS: Record<AiFeatureType, string> = {
  triage: "claude-sonnet-4-6",
  risk: "claude-sonnet-4-6",
  one_sided: "claude-sonnet-4-6",
  missing: "claude-sonnet-4-6",
  translation: "claude-haiku-4-5-20251001",
  obligations: "claude-sonnet-4-6",
  contradictions: "claude-sonnet-4-6",
  review: "claude-sonnet-4-6",
  // v2: Haiku for quick scan + pre-signing (pattern-matching tasks, speed > depth)
  pre_signing: "claude-haiku-4-5-20251001",
};

// ─── Rate Limits ────────────────────────────────────────────────────────────────
// Per-org rate limits enforced at the API route level.
// Conservative for v1 — can be raised per pricing tier later.

export const AI_RATE_LIMITS = {
  /** Full analysis runs (triage + risk + one_sided + missing) per org per hour */
  analysesPerHour: 20,
  /** Individual clause translations per org per hour */
  translationsPerHour: 100,
  /** On-demand features (obligations, contradictions) per org per hour */
  onDemandPerHour: 30,
} as const;

// ─── Document Size Limits ───────────────────────────────────────────────────────
// Maximum document size for AI analysis. Documents exceeding this get a clear
// error rather than a truncated or failed analysis.

export const AI_SIZE_LIMITS = {
  /** Maximum characters in the extracted Markdown sent to Claude */
  maxMarkdownChars: 200_000,
  /** Approximate token equivalent (chars / 4). For cost estimation only. */
  approxMaxTokens: 50_000,
} as const;

// ─── Default Feature Bundle ─────────────────────────────────────────────────────
// The default set of features run when the user clicks "AI Review".
// On-demand features (obligations, contradictions, translation) are triggered
// separately via their own endpoints.

export const DEFAULT_ANALYSIS_FEATURES: AiFeatureType[] = [
  "triage",
  "risk",
  "one_sided",
  "missing",
];

// ─── Max Tokens per Feature ─────────────────────────────────────────────────────
// Controls the max_tokens parameter sent to Claude for each feature.
// With adaptive thinking, this is a hard ceiling for thinking + response text
// combined. Claude won't pad to fill the budget — effort controls reasoning
// depth, max_tokens just ensures there's room.
//
// With adaptive thinking, thinking tokens come OUT of max_tokens. The batch
// API test on a 130k char contract showed Claude using ~10k thinking tokens +
// ~14k output tokens = ~24k total. 32k was consumed entirely by thinking,
// producing zero output (stop_reason: max_tokens). 64k gives ample room for
// both deep thinking and 30-40 findings on large contracts.

export const AI_MAX_TOKENS: Record<AiFeatureType, number> = {
  triage: 32768,
  risk: 16384,
  one_sided: 8192,
  missing: 8192,
  translation: 1024,
  obligations: 16384,
  contradictions: 8192,
  review: 64000,
  pre_signing: 4096, // Pattern matching → small output
};

// Quick scan runs outside the standard pipeline (fire-and-forget during import),
// so it has its own model + token config rather than using AI_MODELS/AI_MAX_TOKENS.
export const QUICK_SCAN_MODEL = "claude-haiku-4-5-20251001";
export const QUICK_SCAN_MAX_TOKENS = 1024;

// Clause chat — ephemeral multi-turn Q&A about selected text. Not a DB-persisted
// feature type, so standalone constants (same pattern as quick scan above).
export const CLAUSE_CHAT_MODEL = "claude-haiku-4-5-20251001";
export const CLAUSE_CHAT_MAX_TOKENS = 2048;

// ─── Thinking Configuration ──────────────────────────────────────────────────
//
// Adaptive thinking (March 2026):
//   Claude decides when and how much to think based on task complexity.
//   Replaces manual budget_tokens, which is deprecated on Sonnet 4.6.
//   Effort parameter provides soft guidance on thinking depth.
//
//   With adaptive + effort="medium":
//     - Short/simple contracts: may skip thinking entirely → fast
//     - Long/complex contracts: thinks deeply → thorough
//     - No budget-filling behavior (unlike manual budget_tokens at low ranges)
//
// History:
//   v1: manual thinking, budget_tokens=10000 → 3-5 min (too much thinking)
//   v2: manual thinking, budget_tokens=5000 + effort=medium → 198s, 11 findings
//   v3: no thinking + effort=low → 94s, 10-15 findings (fast but shallow)
//   v4: adaptive thinking + effort=medium → auto-scales (current)
//
// v3 worked well on 8-page MSAs but produced only 15-20 findings on 40-page
// contracts — effort=low skims rather than deeply analyzing every clause.
// Adaptive thinking solves this by scaling reasoning to document complexity.

export const AI_THINKING_CONFIG: Partial<Record<AiFeatureType, object>> = {
  review: { type: "adaptive" as const },
};

// ─── Effort Configuration ───────────────────────────────────────────────────
// Controls how aggressively Claude reasons. Works alongside thinking config.
//
// With adaptive thinking, effort is a behavioral signal (not a token budget):
//   - "low":    Minimizes thinking, skips on simple tasks
//   - "medium": Balanced — thinks on complex tasks, skips on simple ones
//   - "high":   Always thinks deeply (default if omitted)
//
// Review uses "medium": Anthropic's recommended default for Sonnet 4.6.
// Short contracts may skip thinking entirely; long ones get deep analysis.

export const AI_EFFORT_CONFIG: Partial<Record<AiFeatureType, string>> = {
  review: "medium",
};
