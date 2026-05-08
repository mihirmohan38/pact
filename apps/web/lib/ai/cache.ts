// apps/web/lib/ai/cache.ts
//
// Read/write layer for the contract_ai_analyses cache table.
//
// Cache semantics:
//   - Cache key: (contractId, docVersion, feature, party)
//   - docVersion is a content hash — changes when the document or redline
//     statuses change. No explicit invalidation needed.
//   - Old rows remain (useful for analytics) but are never served once
//     the document changes. Cleanup is a future concern.
//   - Full reviews: check-then-insert to avoid duplicates for the same
//     cache key. Small race window is harmless (UI picks latest row).
//   - Delta reviews: always insert (each has unique baseline/filters).
//
// Staleness fallback:
//   When exact docVersion match fails, getCachedAnalyses falls back to the
//   most recent result for (contractId, feature, party). The caller can pass
//   a currentTextHash to compare against the stored textHash — if they match,
//   the results are still semantically fresh (only Yjs internals changed).
//   If they differ, results are returned as stale: true.

import { db, contractAiAnalyses } from "@pact/db";
import { and, eq, inArray, desc } from "drizzle-orm";
import type { AiFeatureType } from "@pact/db";
import type { RedlineParty } from "@pact/types";
import { migrateReviewResult } from "./schemas";
import type { FindingAction } from "./walkthrough";
import { normalizeFindingActions } from "./walkthrough";

// ─── Types ──────────────────────────────────────────────────────────────────────

export interface CachedAnalysis {
  id: string;
  feature: AiFeatureType;
  result: unknown;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  createdAt: Date | null;
  textHash: string | null;
  findingActions: Record<string, FindingAction> | null;
  /** True when returned from staleness fallback (docVersion didn't match). */
  stale: boolean;
}

// ─── Cache Read ─────────────────────────────────────────────────────────────────

/**
 * Look up cached analysis results for the given features.
 *
 * Returns a Map of feature → result for cache hits. Features not in the map
 * are cache misses and need to be computed via the Claude API.
 *
 * Strategy:
 *   1. Exact docVersion match → stale: false (fresh results).
 *   2. For any missing features, fall back to the latest row for
 *      (contractId, feature, party) regardless of docVersion.
 *      - If the stored textHash matches currentTextHash → stale: false
 *        (only Yjs internals changed, content is semantically identical).
 *      - Otherwise → stale: true (content actually changed, but we still
 *        return the old results so the user doesn't lose their work).
 */
export async function getCachedAnalyses(
  contractId: string,
  docVersion: string,
  features: AiFeatureType[],
  party: RedlineParty,
  currentTextHash?: string,
): Promise<Map<AiFeatureType, CachedAnalysis>> {
  // Step 1: exact docVersion match
  const exactRows = await db
    .select()
    .from(contractAiAnalyses)
    .where(
      and(
        eq(contractAiAnalyses.contractId, contractId),
        eq(contractAiAnalyses.docVersion, docVersion),
        eq(contractAiAnalyses.party, party),
        inArray(contractAiAnalyses.feature, features)
      )
    );

  const results = new Map<AiFeatureType, CachedAnalysis>();
  for (const row of exactRows) {
    results.set(row.feature, rowToCachedAnalysis(row, false));
  }

  // Step 2: staleness fallback for missing features
  const missingFeatures = features.filter((f) => !results.has(f));
  if (missingFeatures.length > 0) {
    // Fetch the most recent rows for each missing feature, ordered by
    // createdAt DESC. We over-fetch (limit = count * 2 as safety margin)
    // and deduplicate by feature client-side.
    const fallbackRows = await db
      .select()
      .from(contractAiAnalyses)
      .where(
        and(
          eq(contractAiAnalyses.contractId, contractId),
          eq(contractAiAnalyses.party, party),
          inArray(contractAiAnalyses.feature, missingFeatures),
        )
      )
      .orderBy(desc(contractAiAnalyses.createdAt))
      .limit(missingFeatures.length * 2);

    // Deduplicate: take the first (latest) row per feature.
    for (const row of fallbackRows) {
      if (results.has(row.feature)) continue;

      // Determine staleness: if textHash matches, content is semantically
      // identical — only Yjs internals changed. Mark as fresh.
      const textHashMatches =
        currentTextHash !== undefined &&
        row.textHash !== null &&
        row.textHash === currentTextHash;

      results.set(row.feature, rowToCachedAnalysis(row, !textHashMatches));
    }
  }

  return results;
}

/** Map a DB row to a CachedAnalysis. */
function rowToCachedAnalysis(
  row: typeof contractAiAnalyses.$inferSelect,
  stale: boolean,
): CachedAnalysis {
  // v2 migration: strip preSigningAlerts from v1 cached review results
  let result = row.result;
  if (row.feature === "review") {
    result = migrateReviewResult(result);
  }

  // Normalize finding actions from v1 (string values, bare keys) to v2
  // (object values, composite keys). Defensive — handles unmigrated rows.
  const rawActions = row.findingActions as Record<string, unknown> | null;
  const findingActions = rawActions && Object.keys(rawActions).length > 0
    ? normalizeFindingActions(rawActions)
    : null;

  return {
    id: row.id,
    feature: row.feature,
    result,
    model: row.model,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    durationMs: row.durationMs,
    createdAt: row.createdAt,
    textHash: row.textHash,
    findingActions,
    stale,
  };
}

// ─── Cache Write ────────────────────────────────────────────────────────────────

/**
 * Cache a single feature result.
 *
 * Behaviour depends on analysisType (defaults to 'full'):
 *   - 'full': Check-then-insert. If a row already exists for the same
 *     (contractId, docVersion, feature, party, analysisType='full'), skip
 *     the insert to avoid duplicates. Two concurrent full reviews for the
 *     same docVersion may both insert (race window is small and harmless —
 *     the UI always picks the latest row).
 *   - 'delta': Always insert. Each delta review has a unique baseline/filter
 *     combination, so duplicates are not a concern.
 */
export async function cacheAnalysis(
  contractId: string,
  docVersion: string,
  party: RedlineParty,
  featureResult: {
    feature: AiFeatureType;
    result: unknown;
    model: string;
    inputTokens: number;
    outputTokens: number;
    durationMs: number;
    triggeredBy: string;
    textHash: string;
    analysisType?: "full" | "delta";
  }
): Promise<void> {
  const analysisType = featureResult.analysisType ?? "full";

  // For full reviews, skip if a row already exists for this exact cache key.
  // This replaces the old ON CONFLICT DO NOTHING that relied on a unique
  // constraint which no longer exists.
  if (analysisType === "full") {
    const existing = await db
      .select({ id: contractAiAnalyses.id })
      .from(contractAiAnalyses)
      .where(
        and(
          eq(contractAiAnalyses.contractId, contractId),
          eq(contractAiAnalyses.docVersion, docVersion),
          eq(contractAiAnalyses.feature, featureResult.feature),
          eq(contractAiAnalyses.party, party),
          eq(contractAiAnalyses.analysisType, "full"),
        )
      )
      .limit(1);

    if (existing.length > 0) {
      return; // Already cached — skip duplicate insert.
    }
  }

  await db
    .insert(contractAiAnalyses)
    .values({
      contractId,
      docVersion,
      feature: featureResult.feature,
      party,
      result: featureResult.result,
      model: featureResult.model,
      inputTokens: featureResult.inputTokens,
      outputTokens: featureResult.outputTokens,
      durationMs: featureResult.durationMs,
      triggeredBy: featureResult.triggeredBy,
      textHash: featureResult.textHash,
      analysisType,
    });
}

// ─── Finding Actions ────────────────────────────────────────────────────────────

/**
 * Update the finding actions for a specific analysis row.
 *
 * v2 format: composite keys ("review:¶7") with object values ({ action, note? }).
 * Scoped to contractId for security — prevents updating rows belonging to
 * other contracts even if the analysisId is guessed.
 */
export async function updateFindingActions(
  analysisId: string,
  contractId: string,
  actions: Record<string, FindingAction>,
): Promise<boolean> {
  const result = await db
    .update(contractAiAnalyses)
    .set({ findingActions: actions })
    .where(
      and(
        eq(contractAiAnalyses.id, analysisId),
        eq(contractAiAnalyses.contractId, contractId),
      )
    )
    .returning({ id: contractAiAnalyses.id });

  return result.length > 0;
}
