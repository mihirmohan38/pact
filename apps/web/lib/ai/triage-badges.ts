/**
 * triage-badges.ts — Pure helper functions for delta review → annotation card linking.
 *
 * buildTriageBadgeMap: Maps AI review findings with linkedMarkId to a
 * DeltaTriageBadge per mark, so AnnotationCards can display inline
 * severity + summary badges for redlines that have AI findings.
 *
 * isCounterpartyAuthor: Checks whether a redline author is classified as
 * 'counterparty' in the contract's partyMap.
 *
 * Both functions are pure (no side effects, no hooks) and fully testable.
 */

import type { ReviewFinding } from "@/components/editor/hooks/useAiAnalysis";
import type { DeltaTriageBadge } from "@/components/editor/AnnotationCard";

/**
 * Build a map from redline mark IDs to triage badge data.
 *
 * Iterates over findings and creates an entry for each finding that has a
 * non-null `linkedMarkId`. Findings without a linked mark (e.g. missing
 * clause findings) are skipped — they have no corresponding annotation card.
 *
 * @param findings - The findings array from the AI review result.
 * @param analysisId - The ID of the analysis these findings belong to.
 * @returns A Map keyed by markId with DeltaTriageBadge values.
 */
export function buildTriageBadgeMap(
  findings: ReviewFinding[],
  analysisId: string,
): Map<string, DeltaTriageBadge> {
  const map = new Map<string, DeltaTriageBadge>();

  for (let i = 0; i < findings.length; i++) {
    const finding = findings[i]!;
    if (finding.linkedMarkId) {
      map.set(finding.linkedMarkId, {
        severity: finding.severity,
        summary: finding.finding,
        analysisId,
        findingIndex: i,
      });
    }
  }

  return map;
}

/**
 * Check whether a redline author is classified as 'counterparty' in the partyMap.
 *
 * Returns false for any null/missing input — safe to call unconditionally.
 *
 * @param authorName - The display name of the redline author.
 * @param partyMap - The contract's partyMap (author name → 'internal' | 'counterparty').
 */
export function isCounterpartyAuthor(
  authorName: string | null,
  partyMap: Record<string, string> | null,
): boolean {
  if (!authorName || !partyMap) return false;
  return partyMap[authorName] === "counterparty";
}
