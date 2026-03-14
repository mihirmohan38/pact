/**
 * clause-status.ts — pure functions for computing left-margin clause
 * indicator status from AI review findings.
 *
 * Absence of a finding on a clause-level anchor implies acceptability.
 * All findings always show regardless of anchor type.
 */

import type { AnchorMap, ReviewFinding, ReviewSeverity } from "@/components/editor/hooks/useAiAnalysis";

// ─── Types ──────────────────────────────────────────────────────────────────────

export type ClauseStatus =
  | { state: "acceptable" }
  | { state: "finding"; severity: ReviewSeverity; count: number }
  | { state: "resolved"; count: number };

// ─── Severity priority ──────────────────────────────────────────────────────────

const SEVERITY_PRIORITY: Record<ReviewSeverity, number> = {
  critical: 3,
  notable: 2,
  informational: 1,
};

// ─── Clause-level anchor detection ──────────────────────────────────────────────

/**
 * Determines whether an anchor ID represents a "clause-level" node that
 * should get an acceptable (green) dot when it has no findings.
 *
 * Clause-level = heading, OR the first paragraph/listItem in a section
 * (i.e., no heading precedes it in the anchor sequence).
 */
export function isClauseLevelAnchor(
  anchorId: string,
  anchorMap: AnchorMap,
): boolean {
  const entry = anchorMap[anchorId];
  if (!entry) return false;

  // Headings are always clause-level.
  if (entry.nodeType === "heading") return true;

  // Check if this is the first paragraph/listItem before any heading.
  // Walk all anchor IDs in order. If we find a heading before this anchor,
  // this is NOT clause-level (it's a body paragraph under a heading).
  const anchorNum = parseInt(anchorId.replace("¶", ""), 10);
  if (isNaN(anchorNum)) return false;

  // Walk backwards from this anchor. If we encounter a heading, this is
  // a body paragraph under that heading — not clause-level.
  for (let i = anchorNum - 1; i >= 1; i--) {
    const prevEntry = anchorMap[`¶${i}`];
    if (!prevEntry) continue;
    if (prevEntry.nodeType === "heading") return false;
  }

  // No heading found before this anchor — it's a first paragraph.
  return true;
}

// ─── Compute clause statuses ────────────────────────────────────────────────────

/**
 * Compute the visual status for each anchor that should display a
 * left-margin indicator dot.
 *
 * Returns a Map<anchorId, ClauseStatus> where:
 *   - Anchors with all findings dismissed/applied → "resolved"
 *   - Anchors with any unresolved finding → "finding" (highest severity)
 *   - Clause-level anchors with no findings → "acceptable"
 */
export function computeClauseStatuses(
  anchorMap: AnchorMap,
  findings: ReviewFinding[],
  dismissedFindings: Set<string>,
  appliedFindings: Set<string>,
  findingKeyFn: (f: ReviewFinding, i: number) => string,
): Map<string, ClauseStatus> {
  const result = new Map<string, ClauseStatus>();

  // Group findings by anchorId
  const findingsByAnchor = new Map<string, Array<{ finding: ReviewFinding; key: string }>>();
  for (let i = 0; i < findings.length; i++) {
    const f = findings[i]!;
    const key = findingKeyFn(f, i);
    const group = findingsByAnchor.get(f.anchorId) ?? [];
    group.push({ finding: f, key });
    findingsByAnchor.set(f.anchorId, group);
  }

  // Process anchors with findings
  for (const [anchorId, group] of findingsByAnchor) {
    const unresolvedFindings = group.filter(
      ({ key }) => !dismissedFindings.has(key) && !appliedFindings.has(key),
    );

    if (unresolvedFindings.length === 0) {
      // All findings are dismissed or applied
      result.set(anchorId, { state: "resolved", count: group.length });
    } else {
      // Find highest severity among unresolved
      let highestSeverity: ReviewSeverity = "informational";
      for (const { finding } of unresolvedFindings) {
        if (SEVERITY_PRIORITY[finding.severity] > SEVERITY_PRIORITY[highestSeverity]) {
          highestSeverity = finding.severity;
        }
      }
      result.set(anchorId, {
        state: "finding",
        severity: highestSeverity,
        count: unresolvedFindings.length,
      });
    }
  }

  // Add acceptable dots for clause-level anchors without findings
  for (const anchorId of Object.keys(anchorMap)) {
    if (result.has(anchorId)) continue;
    if (isClauseLevelAnchor(anchorId, anchorMap)) {
      result.set(anchorId, { state: "acceptable" });
    }
  }

  return result;
}
