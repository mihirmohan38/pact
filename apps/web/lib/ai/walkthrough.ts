// walkthrough.ts
//
// Utilities for the document-order walkthrough in AI Review v2:
//   - WalkthroughItem type (discriminated union: acceptable | finding | alert)
//   - Merge + sort logic for combining review findings, acceptable clauses, and pre-signing alerts
//   - Composite key helpers for finding actions ("review:¶7", "pre_signing:¶22")
//   - normalizeFindingActions: converts v1 format to v2 (defensive runtime normalizer)
//   - Issues remaining counter

import type { ReviewFinding, PreSigningAlert } from "./schemas";

/** Acceptable clause — derived client-side in v2 (not from review result) */
export interface ReviewAcceptable {
  anchorId: string;
  clause: string;
  summary: string;
}

// ─── Types ──────────────────────────────────────────────────────────────────────

/** Action state for a finding or pre-signing alert */
export interface FindingAction {
  action: "dismissed" | "applied" | "accepted_risk";
  note?: string;
}

/** A single item in the document-order walkthrough list */
export type WalkthroughItem =
  | { type: "acceptable"; anchorId: string; clause: string; summary: string }
  | { type: "finding"; anchorId: string; finding: ReviewFinding; action?: FindingAction }
  | { type: "alert"; anchorId: string | null; alert: PreSigningAlert };

// ─── Anchor Sorting ─────────────────────────────────────────────────────────────

/**
 * Extracts the numeric sort key from an anchor ID (e.g. "¶13" → 13).
 * Items without anchors (null) sort to the end (Infinity).
 */
export function anchorSortKey(anchorId: string | null): number {
  if (!anchorId) return Infinity;
  const match = anchorId.match(/¶(\d+)/);
  return match ? parseInt(match[1]!, 10) : Infinity;
}

// ─── Composite Keys ─────────────────────────────────────────────────────────────

/** Prefix sources for composite keys */
export type FindingSource = "review" | "pre_signing";

/** Create a composite key: "review:¶7" or "pre_signing:¶22" */
export function compositeKey(source: FindingSource, anchorId: string): string {
  return `${source}:${anchorId}`;
}

/** Parse a composite key back into its parts. Returns null for invalid keys. */
export function parseCompositeKey(
  key: string
): { source: FindingSource; anchorId: string } | null {
  const colonIndex = key.indexOf(":");
  if (colonIndex === -1) return null;

  const source = key.slice(0, colonIndex);
  const anchorId = key.slice(colonIndex + 1);

  if (source !== "review" && source !== "pre_signing") return null;
  return { source: source as FindingSource, anchorId };
}

// ─── Finding Actions Normalization ──────────────────────────────────────────────

/**
 * Normalizes finding actions from the database to the v2 format.
 *
 * Handles two legacy formats from v1:
 *   1. Non-prefixed keys: "¶7" → "review:¶7" (all v1 actions were review)
 *   2. String values: "dismissed" → { action: "dismissed" }
 *
 * The batch SQL migration (see TDD) transforms rows in bulk, but this
 * runtime normalizer is a defensive fallback for any rows missed by the
 * migration or edge cases during rollout.
 */
export function normalizeFindingActions(
  actions: Record<string, unknown>
): Record<string, FindingAction> {
  const result: Record<string, FindingAction> = {};

  for (const [key, value] of Object.entries(actions)) {
    // Normalize key: add "review:" prefix if missing
    const normalizedKey =
      key.startsWith("review:") || key.startsWith("pre_signing:")
        ? key
        : `review:${key}`;

    // Normalize value: string → { action: string }
    if (typeof value === "string") {
      result[normalizedKey] = { action: value as FindingAction["action"] };
    } else if (value && typeof value === "object" && "action" in value) {
      result[normalizedKey] = value as FindingAction;
    }
    // Skip invalid values silently
  }

  return result;
}

// ─── Walkthrough Builder ────────────────────────────────────────────────────────

/**
 * Merges review findings, acceptable clauses, and pre-signing alerts into
 * a single document-order list sorted by anchor position.
 *
 * Dismissed findings are excluded from the list.
 * Applied and accepted findings are included with their action data.
 */
export function buildWalkthroughItems(
  findings: ReviewFinding[],
  acceptable: ReviewAcceptable[],
  alerts: PreSigningAlert[],
  actions: Record<string, FindingAction>
): WalkthroughItem[] {
  const items: WalkthroughItem[] = [];

  // Acceptable clauses
  for (const a of acceptable) {
    items.push({
      type: "acceptable",
      anchorId: a.anchorId,
      clause: a.clause,
      summary: a.summary,
    });
  }

  // Review findings (exclude dismissed)
  for (const f of findings) {
    const key = compositeKey("review", f.anchorId);
    const action = actions[key];

    if (action?.action === "dismissed") continue;

    items.push({
      type: "finding",
      anchorId: f.anchorId,
      finding: f,
      ...(action ? { action } : {}),
    });
  }

  // Pre-signing alerts
  for (const a of alerts) {
    items.push({
      type: "alert",
      anchorId: a.anchorId,
      alert: a,
    });
  }

  // Sort by document position (anchor index)
  return items.sort((a, b) => anchorSortKey(a.anchorId) - anchorSortKey(b.anchorId));
}

// ─── Issues Remaining Counter ───────────────────────────────────────────────────

/**
 * Counts the number of review findings that haven't been resolved
 * (applied, accepted, or dismissed). Pre-signing alerts are NOT counted
 * toward the "issues remaining" total — they are factual observations,
 * not negotiation points.
 */
export function countIssuesRemaining(
  findings: ReviewFinding[],
  actions: Record<string, FindingAction>
): number {
  let count = 0;
  for (const f of findings) {
    const key = compositeKey("review", f.anchorId);
    if (!actions[key]) count++;
  }
  return count;
}
