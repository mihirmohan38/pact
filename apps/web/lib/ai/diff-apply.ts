/**
 * diff-apply — computes a minimal word-aware diff between two strings and
 * returns a list of operations the editor can apply as redlines.
 *
 * Uses Google's diff-match-patch library with semantic cleanup, which promotes
 * diffs to word boundaries so changes read naturally in legal text.
 *
 * Usage:
 *   const ops = computeSmartDiff("within 30 days", "within 15 days");
 *   // => [{ type: "equal", text: "within " },
 *   //     { type: "delete", text: "30" },
 *   //     { type: "insert", text: "15" },
 *   //     { type: "equal", text: " days" }]
 */

import DiffMatchPatch from "diff-match-patch";

// ─── Types ──────────────────────────────────────────────────────────────────────

export type DiffOp =
  | { type: "equal"; text: string }
  | { type: "delete"; text: string }
  | { type: "insert"; text: string };

// diff-match-patch uses numeric constants for diff types
const DIFF_DELETE = -1;
const DIFF_INSERT = 1;
const DIFF_EQUAL = 0;

// ─── Public API ─────────────────────────────────────────────────────────────────

/**
 * Compute a smart diff between `original` and `suggested` text.
 *
 * Returns a list of operations in document order. Adjacent delete+insert pairs
 * represent a "replace" — the caller groups them via a shared `groupId`.
 *
 * Returns an empty array if the strings are identical (no redlines needed).
 */
export function computeSmartDiff(
  original: string,
  suggested: string,
): DiffOp[] {
  if (original === suggested) return [];

  const dmp = new DiffMatchPatch();
  const rawDiffs = dmp.diff_main(original, suggested);

  // Semantic cleanup: promotes character-level diffs to word boundaries.
  // "The cat sat" → "The dog sat" becomes a single "cat"→"dog" swap
  // instead of character-by-character c→d, a→o, t→g.
  dmp.diff_cleanupSemantic(rawDiffs);

  return rawDiffs.map(([type, text]) => {
    switch (type) {
      case DIFF_DELETE:
        return { type: "delete" as const, text };
      case DIFF_INSERT:
        return { type: "insert" as const, text };
      case DIFF_EQUAL:
        return { type: "equal" as const, text };
      default:
        throw new Error(`Unknown diff type: ${type}`);
    }
  });
}

/**
 * Returns true if the diff result contains any actual changes.
 * Useful for short-circuiting when the AI's suggested text is identical
 * to the current text (after whitespace normalization, etc.).
 */
export function hasChanges(ops: DiffOp[]): boolean {
  return ops.some((op) => op.type !== "equal");
}
