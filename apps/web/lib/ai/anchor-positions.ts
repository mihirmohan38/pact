/**
 * anchor-positions.ts — shared utility for resolving ¶N anchors to
 * ProseMirror positions from a live editor document.
 *
 * Used by:
 *   - useApplyFinding (apply AI suggestions as redlines)
 *   - ClauseIndicators (left-margin dots)
 *   - Clause focus mode (getClauseRange, getAnnotationIdsInRange)
 *
 * The numbering mirrors server-side extractForAi exactly: every non-empty
 * heading and paragraph (including inside list items and table cells) gets
 * a sequential ¶ anchor.
 */

import type { Editor } from "@tiptap/core";
import type { AnchorMap } from "@/components/editor/hooks/useAiAnalysis";
import { isClauseLevelAnchor } from "./clause-status";

/**
 * Build a map of ¶N → ProseMirror position by walking the live editor doc.
 * Every non-empty heading, paragraph (including inside list items and table
 * cells) gets a sequential ¶ anchor.
 */
export function buildLiveAnchorPositions(editor: Editor): Map<string, number> {
  const positions = new Map<string, number>();
  let index = 1;

  editor.state.doc.descendants((node, pos) => {
    const type = node.type.name;

    if (type === "heading") {
      positions.set(`¶${index}`, pos);
      index++;
      return false;
    }

    if (type === "paragraph" && node.textContent.trim()) {
      positions.set(`¶${index}`, pos);
      index++;
      return false;
    }

    // Descend into container nodes (doc, page, list, listItem, blockquote,
    // table, tableRow, tableCell, tableHeader) to reach their paragraphs.
    return true;
  });

  return positions;
}

/**
 * Compute the ProseMirror position range [from, to) for a clause.
 *
 * A "clause" is defined as the region from a clause-level anchor to the next
 * clause-level anchor (or end of document). This includes the heading and all
 * body paragraphs underneath it.
 *
 * Returns null if the anchorId doesn't exist or anchorMap is missing.
 */
export function getClauseRange(
  anchorId: string,
  editor: Editor,
  anchorMap: AnchorMap,
): { from: number; to: number; clauseName: string } | null {
  const positions = buildLiveAnchorPositions(editor);
  const startPos = positions.get(anchorId);
  if (startPos === undefined) return null;

  // Find the clause-level anchor that contains this anchorId.
  // If anchorId itself is clause-level, use it. Otherwise walk backwards
  // to find the nearest clause-level anchor.
  const anchorNum = parseInt(anchorId.replace("¶", ""), 10);
  if (isNaN(anchorNum)) return null;

  let clauseAnchorNum = anchorNum;
  let clauseAnchorId = anchorId;
  if (!isClauseLevelAnchor(anchorId, anchorMap)) {
    for (let i = anchorNum - 1; i >= 1; i--) {
      const id = `¶${i}`;
      if (isClauseLevelAnchor(id, anchorMap)) {
        clauseAnchorNum = i;
        clauseAnchorId = id;
        break;
      }
    }
  }

  const clauseStart = positions.get(clauseAnchorId);
  if (clauseStart === undefined) return null;

  // Find the next clause-level anchor after this one.
  const allAnchorNums = Array.from(positions.keys())
    .map((k) => parseInt(k.replace("¶", ""), 10))
    .filter((n) => !isNaN(n))
    .sort((a, b) => a - b);

  let clauseEnd = editor.state.doc.content.size;
  for (const num of allAnchorNums) {
    if (num <= clauseAnchorNum) continue;
    const id = `¶${num}`;
    if (isClauseLevelAnchor(id, anchorMap)) {
      const nextPos = positions.get(id);
      if (nextPos !== undefined) {
        clauseEnd = nextPos;
      }
      break;
    }
  }

  // Extract clause name from the heading text.
  let clauseName = "";
  const clausePos = positions.get(clauseAnchorId);
  if (clausePos !== undefined) {
    editor.state.doc.nodesBetween(clausePos, clausePos + 1, (node) => {
      if (node.type.name === "heading" || node.type.name === "paragraph") {
        clauseName = node.textContent.trim().slice(0, 80);
        return false;
      }
    });
  }

  return { from: clauseStart, to: clauseEnd, clauseName };
}

/**
 * Find all comment and redline mark IDs that fall within a ProseMirror
 * position range [from, to).
 *
 * Walks descendants in the range and collects unique mark attribute values.
 */
export function getAnnotationIdsInRange(
  editor: Editor,
  from: number,
  to: number,
): { commentIds: Set<string>; redlineMarkIds: Set<string> } {
  const commentIds = new Set<string>();
  const redlineMarkIds = new Set<string>();

  const { doc, schema } = editor.state;
  const commentMarkType = schema.marks["commentMark"];
  const insertionMarkType = schema.marks["insertionMark"];
  const deletionMarkType = schema.marks["deletionMark"];

  doc.nodesBetween(from, to, (node) => {
    if (!node.isText) return;
    for (const mark of node.marks) {
      if (commentMarkType && mark.type === commentMarkType && mark.attrs.commentId) {
        commentIds.add(mark.attrs.commentId as string);
      }
      if (insertionMarkType && mark.type === insertionMarkType && mark.attrs.redlineId) {
        redlineMarkIds.add(mark.attrs.redlineId as string);
      }
      if (deletionMarkType && mark.type === deletionMarkType && mark.attrs.redlineId) {
        redlineMarkIds.add(mark.attrs.redlineId as string);
      }
    }
  });

  return { commentIds, redlineMarkIds };
}
