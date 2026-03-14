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
// In manual thinking mode, this is ONLY for the visible JSON output — thinking
// has its own separate budget_tokens pool. So 16k is plenty for ~20 findings.
//
// History: Was 128k when using adaptive thinking (shared ceiling for thinking +
// output). Switched to manual mode to prevent thinking from eating the output
// budget, which caused either truncation (low max_tokens) or 10-min hangs (high).

export const AI_MAX_TOKENS: Record<AiFeatureType, number> = {
  triage: 32768,
  risk: 16384,
  one_sided: 8192,
  missing: 8192,
  translation: 1024,
  obligations: 16384,
  contradictions: 8192,
  review: 16384,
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
// Extended thinking research findings (from Anthropic docs, March 2026):
//
// 1. Start at minimum (1,024 tokens) and increase incrementally. There's no
//    formula for "right" budget — it depends on the task.
//
// 2. Quality vs. budget is LOGARITHMIC — doubling tokens doesn't double quality,
//    but consistently improves it. Diminishing returns above ~32k.
//
// 3. Claude tends to fill the budget you give it at lower ranges. If you set
//    10k, it will use close to 10k even if 3k would suffice.
//
// 4. For Sonnet 4.6 non-coding use cases (like contract analysis), Anthropic
//    recommends: effort="low" + budget_tokens=16384, or effort="medium" for
//    more depth. We use effort="medium" + budget_tokens=5000.
//
// 5. The `effort` parameter controls how aggressively Claude reasons. Combined
//    with budget_tokens, it provides a quality/latency dial:
//      - "low":    Skip thinking on simple tasks, fast
//      - "medium": Think on moderately complex tasks (our default)
//      - "high":   Think deeply on everything (expensive, slow)
//
// 6. budget_tokens must be < max_tokens (unless using interleaved thinking).
//
// 7. Changing thinking parameters invalidates prompt cache breakpoints
//    (but system prompts remain cached).
//
// History:
//   v1: adaptive thinking + effort=high → 10-min hangs (shared ceiling)
//   v2: manual thinking, budget_tokens=10000 → 3-5 min (too much thinking)
//   v3: manual thinking, budget_tokens=5000 + effort=medium → current
//
// TODO: Evaluate whether adaptive thinking (no budget_tokens) with effort="medium"
//       produces equivalent quality. Would simplify config and let Claude
//       decide how much to think per contract.
// A/B test results (8-page MSA, Sonnet 4.6, structured output):
//
//   | Config                              | Pipeline | Findings | Quality   |
//   |-------------------------------------|----------|----------|-----------|
//   | budget=5000, effort=medium           | 198s     | 11       | good (1 dup) |
//   | budget=1024, effort=medium           | 245s     | —        | worse     |
//   | budget=1024, effort=low              | 173s     | 18       | verbose   |
//   | no thinking, effort=low             | 94s      | 10-15    | best      |
//
// Conclusion: Extended thinking hurts more than it helps for contract review.
// No thinking + effort=low produces equal or better quality at ~2x speed.
// budget=1024 with thinking is *worse* than no thinking — Claude spends tokens
// reasoning poorly within a tiny budget, then overproduces.

export const AI_THINKING_CONFIG: Partial<Record<AiFeatureType, object>> = {
  // review: disabled — no thinking produces better quality at 2x speed.
  // Re-enable if a future model benefits from thinking on legal analysis.
};

// ─── Effort Configuration ───────────────────────────────────────────────────
// Controls how aggressively Claude reasons. Works alongside thinking config.
// See thinking config notes above for the research behind these choices.
//
// "low" for review: A/B tested — equal quality, 2x faster than "medium".

export const AI_EFFORT_CONFIG: Partial<Record<AiFeatureType, string>> = {
  review: "low",
};
