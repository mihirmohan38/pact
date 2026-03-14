/**
 * anchor-positions.ts — shared utility for resolving ¶N anchors to
 * ProseMirror positions from a live editor document.
 *
 * Used by:
 *   - useApplyFinding (apply AI suggestions as redlines)
 *   - ClauseIndicators (left-margin dots)
 *
 * The numbering mirrors server-side extractForAi exactly: every non-empty
 * heading and paragraph (including inside list items and table cells) gets
 * a sequential ¶ anchor.
 */

import type { Editor } from "@tiptap/core";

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
