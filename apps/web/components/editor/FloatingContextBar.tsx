"use client";

/**
 * FloatingContextBar — vertical action pill on the right margin of the page.
 *
 * Appears when the user selects text in the editor. Positioned at the
 * vertical center of the selection, just outside the page's right edge.
 *
 * Shows:
 *   - Comment icon — triggers comment creation
 *   - Simplify icon — triggers plain English translation (hidden if < 20 chars)
 *   - Ask AI icon — opens clause chat popover (hidden if < 20 chars)
 *   - "+" icon — placeholder for future tools
 *
 * The bar disappears when:
 *   - Selection is cleared
 *   - User clicks outside the bar
 *   - A comment is created (bar is replaced by the compose form in the panel)
 *
 * DESIGN.md:
 *   - bg-white card with border-border, shadow-sm, rounded-xl
 *   - Icon buttons h-[30px] w-[30px]
 *
 * Positioning strategy:
 *   The bar is positioned `absolute` inside `.editor-canvas` (position:relative).
 *   We find the `.editor-page` containing the selection by traversing UP from
 *   the DOM node at the ProseMirror selection position. Viewport coordinates
 *   from `coordsAtPos()` are converted to canvas-relative offsets by
 *   subtracting the canvas bounding rect and adding scrollTop.
 */

import { useEffect, useRef, useState, useCallback } from "react";
import type { Editor } from "@tiptap/react";
import { MessageSquare, Sparkles, Plus } from "lucide-react";
import { TranslateIcon } from "./TranslateIcon";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SIMPLIFY_MIN_CHARS } from "@/lib/ai/simplify";

interface FloatingContextBarProps {
  editor: Editor | null;
  onAddComment: () => void;
  onSimplify: () => void;
  onAskAI: () => void;
}

export function FloatingContextBar({
  editor,
  onAddComment,
  onSimplify,
  onAskAI,
}: FloatingContextBarProps) {
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [selectionLength, setSelectionLength] = useState(0);
  const canvasRef = useRef<HTMLElement | null>(null);

  const updatePosition = useCallback(() => {
    if (!editor || !editor.view || editor.isDestroyed) {
      setPosition(null);
      setSelectionLength(0);
      return;
    }

    const { from, to, empty } = editor.state.selection;
    if (empty || from === to) {
      setPosition(null);
      setSelectionLength(0);
      return;
    }

    // Compute the text length of the selection for the simplify guard.
    const selectedText = editor.state.doc.textBetween(from, to, " ");
    setSelectionLength(selectedText.trim().length);

    try {
      const view = editor.view;
      const startCoords = view.coordsAtPos(from);
      const endCoords = view.coordsAtPos(to);

      // Find the .editor-page containing the selection by traversing UP from
      // the DOM node at the selection start. We cannot use
      // `view.dom.closest(".editor-page")` because .editor-page nodes are
      // CHILD NodeViews rendered inside the ProseMirror root, not ancestors.
      const domAtPos = view.domAtPos(from);
      const selNode =
        domAtPos.node instanceof HTMLElement
          ? domAtPos.node
          : domAtPos.node.parentElement;

      if (!selNode) {
        setPosition(null);
        return;
      }

      const page = selNode.closest(".editor-page") as HTMLElement | null;
      if (!page) {
        setPosition(null);
        return;
      }

      // Cache the canvas ref — it doesn't change between calls.
      if (!canvasRef.current) {
        canvasRef.current = page.closest(".editor-canvas") as HTMLElement | null;
      }
      const canvas = canvasRef.current;
      if (!canvas) {
        setPosition(null);
        return;
      }

      const canvasRect = canvas.getBoundingClientRect();
      const pageRect = page.getBoundingClientRect();

      // Vertical center of selection → canvas-relative offset (+ scrollTop).
      const selectionMidY = (startCoords.top + endCoords.bottom) / 2;
      const top = selectionMidY - canvasRect.top + canvas.scrollTop;
      // Just outside the page's right edge.
      const left = pageRect.right - canvasRect.left + 8;

      setPosition({ top, left });
    } catch {
      // coordsAtPos or domAtPos can throw on edge cases (destroyed view, etc.)
      setPosition(null);
    }
  }, [editor]);

  useEffect(() => {
    if (!editor) return;

    // Listen for selection changes to update bar position.
    editor.on("selectionUpdate", updatePosition);
    editor.on("transaction", updatePosition);

    return () => {
      editor.off("selectionUpdate", updatePosition);
      editor.off("transaction", updatePosition);
    };
  }, [editor, updatePosition]);

  if (!position || !editor) return null;

  // Verify there's still a non-empty selection.
  const { empty } = editor.state.selection;
  if (empty) return null;

  const showSimplify = selectionLength >= SIMPLIFY_MIN_CHARS;

  return (
    <div
      className="absolute z-40 flex flex-col items-center gap-0.5 rounded-xl border border-border bg-white p-1 shadow-[0_1px_3px_rgba(120,100,80,0.08)]"
      style={{
        top: `${position.top}px`,
        left: `${position.left}px`,
        transform: "translateY(-50%)",
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={onAddComment}
            aria-label="Add comment"
            className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground"
          >
            <MessageSquare size={16} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="left">
          <p>Add comment</p>
        </TooltipContent>
      </Tooltip>

      {showSimplify && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onSimplify}
              aria-label="Simplify"
              className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground"
            >
              <TranslateIcon size={16} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="left">
            <p>In plain English</p>
          </TooltipContent>
        </Tooltip>
      )}

      {showSimplify && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              onClick={onAskAI}
              aria-label="Ask AI"
              className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground"
            >
              <Sparkles size={16} strokeWidth={2} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="left">
            <p>Ask AI</p>
          </TooltipContent>
        </Tooltip>
      )}

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            aria-label="More actions"
            disabled
            className="flex h-[30px] w-[30px] items-center justify-center rounded-lg text-muted-foreground/40 cursor-not-allowed"
          >
            <Plus size={16} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="left">
          <p>More actions (coming soon)</p>
        </TooltipContent>
      </Tooltip>
    </div>
  );
}
