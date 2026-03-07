"use client";

/**
 * InlineCommentComposer — floating card for composing a new comment.
 *
 * Appears on the right margin of the page, vertically aligned with the
 * selected text — matching Google Docs' inline comment UX.
 *
 * The card shows:
 *   - Author avatar + display name
 *   - Auto-focused text input (placeholder: "Comment or add others with @")
 *   - Cancel + Comment buttons
 *
 * Positioned absolute inside `.editor-canvas` (position:relative).
 * Coordinates are calculated from the selection's viewport position,
 * converted to canvas-relative offsets (accounting for scroll).
 *
 * DESIGN.md compliance:
 *   - bg-white card, border-border, shadow-sm, rounded-xl
 *   - Three text colors only (foreground / muted-foreground / foreground/30)
 *   - Inter (font-sans) for all UI text
 *   - Primary button: bg-primary text-primary-foreground rounded-md
 */

import { useEffect, useRef, useState, useCallback } from "react";
import type { Editor } from "@tiptap/react";
import { Lock, Globe } from "lucide-react";
import { cn } from "@/lib/utils";

interface InlineCommentComposerProps {
  editor: Editor;
  /** Author display name shown in the card header. */
  authorName: string;
  /** Called with the comment body text and visibility when submitted. */
  onSubmit: (body: string, visibility: "internal" | "external") => void;
  /** Called when the user cancels — the caller removes the pending mark. */
  onCancel: () => void;
  /**
   * When true, the visibility toggle is hidden — external users always post
   * external comments (the API enforces it server-side).
   */
  isExternal?: boolean;
}

export function InlineCommentComposer({
  editor,
  authorName,
  onSubmit,
  onCancel,
  isExternal = false,
}: InlineCommentComposerProps) {
  const [text, setText] = useState("");
  const [visibility, setVisibility] = useState<"internal" | "external">(
    isExternal ? "external" : "internal"
  );
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  // ── Calculate position once on mount ─────────────────────────────────────
  // We snapshot the selection coordinates at mount time (the mark is already
  // applied, so the selection hasn't changed yet). This keeps the card stable
  // even if the user's cursor moves while typing in the input.
  useEffect(() => {
    if (!editor?.view) return;

    try {
      const view = editor.view;
      const { from, to } = editor.state.selection;

      const startCoords = view.coordsAtPos(from);
      const endCoords = view.coordsAtPos(to);

      // Find the page element from the DOM node at selection start.
      const domAtPos = view.domAtPos(from);
      const selNode =
        domAtPos.node instanceof HTMLElement
          ? domAtPos.node
          : domAtPos.node.parentElement;
      const page = selNode?.closest(".editor-page") as HTMLElement | null;
      const canvas = page?.closest(".editor-canvas") as HTMLElement | null;

      if (!page || !canvas) return;

      const canvasRect = canvas.getBoundingClientRect();
      const pageRect = page.getBoundingClientRect();

      // Vertical top of selection → canvas-relative offset (+ scrollTop).
      const selectionTopY = startCoords.top;
      const top = selectionTopY - canvasRect.top + canvas.scrollTop;
      // Right edge of the page + 12px gap.
      const left = pageRect.right - canvasRect.left + 12;

      setPosition({ top, left });
    } catch {
      // If positioning fails, fall back to not showing (caller can still use panel).
    }
    // Only run once on mount — position is a snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Auto-focus the input on mount ────────────────────────────────────────
  useEffect(() => {
    // Small delay to ensure the DOM has painted the card.
    const timer = setTimeout(() => {
      inputRef.current?.focus();
    }, 50);
    return () => clearTimeout(timer);
  }, []);

  // ── Close on Escape ──────────────────────────────────────────────────────
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onCancel]);

  const handleSubmit = useCallback(() => {
    const trimmed = text.trim();
    if (!trimmed) return;
    onSubmit(trimmed, visibility);
  }, [text, visibility, onSubmit]);

  // Author initials for avatar.
  const initials = authorName
    .split(" ")
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  if (!position) return null;

  return (
    <div
      ref={cardRef}
      className="absolute z-30 w-[280px] rounded-xl border border-border bg-white p-4 shadow-sm"
      style={{
        top: `${position.top}px`,
        left: `${position.left}px`,
      }}
      // Prevent clicks inside the composer from bubbling to the editor
      // (which would clear the selection and break the comment flow).
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Author header */}
      <div className="mb-3 flex items-center gap-2">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
          {initials}
        </div>
        <span className="text-sm font-medium text-foreground truncate">
          {authorName}
        </span>
      </div>

      {/* Input */}
      <input
        ref={inputRef}
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            handleSubmit();
          }
        }}
        placeholder="Add a comment..."
        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-foreground/30 focus:outline-none focus:ring-1 focus:ring-ring"
      />

      {/* Visibility toggle — hidden for external users (always external) */}
      {!isExternal && (
        <button
          type="button"
          onClick={() => setVisibility((v) => (v === "internal" ? "external" : "internal"))}
          className={cn(
            "mt-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition-colors duration-150",
            visibility === "internal"
              ? "bg-[oklch(0.95_0.04_250)] text-[oklch(0.45_0.15_250)]"
              : "bg-[oklch(0.95_0.04_70)] text-[oklch(0.45_0.15_70)]",
          )}
        >
          {visibility === "internal" ? (
            <Lock size={10} strokeWidth={2.5} />
          ) : (
            <Globe size={10} strokeWidth={2.5} />
          )}
          <span className="text-[11px] font-medium">
            {visibility === "internal" ? "Only your team" : "Shared with all parties"}
          </span>
        </button>
      )}

      {/* Actions */}
      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          onClick={onCancel}
          className="text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          Cancel
        </button>
        <button
          onClick={handleSubmit}
          disabled={!text.trim()}
          className="rounded-md bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 transition-colors"
        >
          Comment
        </button>
      </div>
    </div>
  );
}
