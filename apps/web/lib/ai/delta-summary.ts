// apps/web/lib/ai/delta-summary.ts
//
// Computes change summary statistics for delta reviews.
//
// Queries redlines and comments from the DB to determine how many changes
// match the delta filter criteria. The result is stored on the analysis row
// for display in the UI history list ("4 redlines, 2 comments since Jan 4").
//
// This is a server-only module (uses DB queries via Drizzle).

import { db, redlines, comments } from "@pact/db";
import { eq, and, gte, sql } from "drizzle-orm";
import type { RedlineParty } from "@pact/types";
import type { ChangeSummary } from "./schemas";

/**
 * Compute summary statistics for the changes matching a delta filter.
 *
 * Counts redlines and comments that match the given criteria:
 *   - baselineDate → only changes created on or after this date
 *   - partyFilter + partyMap → only changes by authors whose mapped party matches
 *
 * wordsChanged is an estimate based on the sum of proposedText character lengths
 * of matching redlines, divided by 5 (average word length). This is a rough
 * approximation since we don't have word-level diffs — it's used for UI display
 * only, not for any computation.
 *
 * @param contractId - The contract to query
 * @param filter - Delta filter criteria
 * @returns Summary counts of matching changes
 */
export async function computeChangeSummary(
  contractId: string,
  filter: {
    baselineDate?: Date;
    partyFilter?: string;
    partyMap?: Record<string, string>;
  },
): Promise<ChangeSummary> {
  // ── Query matching redlines ──────────────────────────────────────────────

  // Build WHERE conditions for redlines
  const redlineConditions = [eq(redlines.contractId, contractId)];
  if (filter.baselineDate) {
    redlineConditions.push(gte(redlines.createdAt, filter.baselineDate));
  }
  if (filter.partyFilter) {
    // Party filter maps directly to the `party` column on redlines
    redlineConditions.push(eq(redlines.party, filter.partyFilter as RedlineParty));
  }

  const redlineRows = await db
    .select({
      count: sql<number>`count(*)::int`,
      totalChars: sql<number>`coalesce(sum(length(${redlines.proposedText})), 0)::int`,
    })
    .from(redlines)
    .where(and(...redlineConditions));

  const redlinesAdded = redlineRows[0]?.count ?? 0;
  const totalChars = redlineRows[0]?.totalChars ?? 0;

  // ── Query matching comments ──────────────────────────────────────────────

  const commentConditions = [eq(comments.contractId, contractId)];
  if (filter.baselineDate) {
    commentConditions.push(gte(comments.createdAt, filter.baselineDate));
  }
  if (filter.partyFilter) {
    commentConditions.push(eq(comments.party, filter.partyFilter as RedlineParty));
  }

  const commentRows = await db
    .select({
      count: sql<number>`count(*)::int`,
    })
    .from(comments)
    .where(and(...commentConditions));

  const commentsAdded = commentRows[0]?.count ?? 0;

  // Estimate words changed: total chars / 5 (average word length)
  const wordsChanged = Math.round(totalChars / 5);

  return {
    redlinesAdded,
    commentsAdded,
    wordsChanged,
  };
}
