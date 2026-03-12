// apps/web/lib/ai/hash.ts
//
// Deterministic content hashing for AI analysis cache invalidation.
//
// Two hash functions:
//   - computeDocVersion: full Tiptap JSON + redline statuses (exact cache key)
//   - computeTextHash: text-only content + structural markers (staleness check)
//
// computeTextHash ignores marks, formatting, and Yjs internal metadata so that
// non-semantic changes (Yjs flush, comment marks, bold toggle) don't falsely
// invalidate the AI analysis cache. When the textHash matches, results are
// still relevant even if docVersion has changed.
//
// Both return 16 hex characters of SHA-256 — enough for collision avoidance
// at our scale (2^64 combinations).

import { createHash } from "crypto";
import type { JSONContent } from "@tiptap/core";

/**
 * Compute a deterministic content hash for cache key purposes.
 *
 * Two documents with identical content and identical redline states
 * will always produce the same hash. Changing any text, or accepting/
 * rejecting any redline, changes the hash and triggers a cache miss.
 *
 * Redline states are sorted by ID before hashing to ensure determinism
 * regardless of the order rows are returned from the database.
 */
export function computeDocVersion(
  tiptapJson: JSONContent,
  redlineStates: Array<{ id: string; status: string }>
): string {
  // Sort redline states by ID for deterministic ordering — the DB may
  // return them in any order, but the hash must be stable.
  const sortedRedlines = [...redlineStates].sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const payload = JSON.stringify({ doc: tiptapJson, redlines: sortedRedlines });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

// ─── Text-only hash ──────────────────────────────────────────────────────────

/**
 * Extract a canonical text representation from a Tiptap JSON tree.
 *
 * Includes:
 *   - All text content (node.text)
 *   - Structural markers: heading level, list type, table/row/cell boundaries
 *   - Node ordering
 *
 * Ignores:
 *   - All marks (bold, italic, commentId, redlineId, etc.)
 *   - Formatting attrs (textAlign, background, borderData, fontFamily, etc.)
 *   - Yjs internal metadata
 *
 * The output is a deterministic string suitable for hashing.
 */
export function extractTextContent(node: JSONContent): string {
  // Text leaf — return raw text, ignore marks entirely
  if (node.type === "text") return node.text ?? "";

  const parts: string[] = [];

  // Structural markers — only semantically meaningful attrs
  switch (node.type) {
    case "heading":
      parts.push(`H${(node.attrs as Record<string, unknown>)?.level ?? 1}:`);
      break;
    case "bulletList":
      parts.push("UL:");
      break;
    case "orderedList":
      parts.push("OL:");
      break;
    case "table":
      parts.push("TABLE:");
      break;
    case "tableRow":
      parts.push("TR:");
      break;
    case "tableCell":
    case "tableHeader":
      parts.push("TD:");
      break;
    case "blockquote":
      parts.push("BQ:");
      break;
    case "horizontalRule":
      parts.push("HR");
      break;
    case "hardBreak":
      parts.push("BR");
      break;
    // paragraph, doc, page, listItem — just recurse, no marker needed
    // (paragraph boundary is implicit from the trailing newline)
  }

  // Recurse into children
  if (node.content) {
    for (const child of node.content) {
      parts.push(extractTextContent(child));
    }
  }

  // Paragraph/heading boundary marker
  if (node.type === "paragraph" || node.type === "heading") {
    parts.push("\n");
  }

  return parts.join("");
}

/**
 * Compute a text-only content hash for staleness comparison.
 *
 * Unlike computeDocVersion (which hashes the full Tiptap JSON), this
 * function extracts only text content and structural markers. This means
 * non-semantic changes (Yjs flush, comment/redline mark additions,
 * formatting toggles) do NOT change the hash.
 *
 * Used for staleness detection: if textHash matches, the analysis results
 * are still relevant even if the docVersion (full JSON hash) has changed.
 *
 * Redline statuses ARE included because accepting/rejecting a redline
 * changes the analysis context (triage categories shift).
 */
export function computeTextHash(
  tiptapJson: JSONContent,
  redlineStates: Array<{ id: string; status: string }>
): string {
  const textContent = extractTextContent(tiptapJson);
  const sortedRedlines = [...redlineStates].sort((a, b) =>
    a.id.localeCompare(b.id)
  );
  const payload = JSON.stringify({ text: textContent, redlines: sortedRedlines });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}
