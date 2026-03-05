/**
 * useAnnotationPosition — shared positioning for inline annotation cards.
 *
 * Given a ProseMirror document position (from a mark), calculates the
 * canvas-relative coordinates for placing a card in the right margin,
 * vertically aligned with the marked text.
 *
 * Used by:
 *   - InlineCommentComposer (comment creation card)
 *   - AnnotationCard (persistent comment + redline cards)
 *
 * Positioning strategy:
 *   1. `coordsAtPos(pos)` gives viewport coordinates of the mark start.
 *   2. Find the `.editor-page` containing that DOM node.
 *   3. Convert viewport coords to `.editor-canvas`-relative offsets
 *      by subtracting canvas bounding rect and adding scrollTop.
 *   4. Place the card just outside the page's right edge (+ 12px gap).
 */

import { useCallback, useRef } from "react";
import type { Editor } from "@tiptap/react";

export interface AnnotationPosition {
  top: number;
  left: number;
}

/**
 * Returns a function that, given a document position, computes the
 * canvas-relative coordinates for an annotation card.
 */
export function useAnnotationPosition(editor: Editor | null) {
  const canvasRef = useRef<HTMLElement | null>(null);

  const getPosition = useCallback(
    (pos: number): AnnotationPosition | null => {
      if (!editor?.view || editor.isDestroyed) return null;

      try {
        const view = editor.view;
        const coords = view.coordsAtPos(pos);

        const domAtPos = view.domAtPos(pos);
        const selNode =
          domAtPos.node instanceof HTMLElement
            ? domAtPos.node
            : domAtPos.node.parentElement;
        if (!selNode) return null;

        const page = selNode.closest(".editor-page") as HTMLElement | null;
        if (!page) return null;

        if (!canvasRef.current) {
          canvasRef.current = page.closest(
            ".editor-canvas"
          ) as HTMLElement | null;
        }
        const canvas = canvasRef.current;
        if (!canvas) return null;

        const canvasRect = canvas.getBoundingClientRect();
        const pageRect = page.getBoundingClientRect();

        const top = coords.top - canvasRect.top + canvas.scrollTop;
        const left = pageRect.right - canvasRect.left + 12;

        return { top, left };
      } catch {
        return null;
      }
    },
    [editor]
  );

  return { getPosition };
}
