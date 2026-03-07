"use client";

/**
 * InlineAnnotationBubbles — persistent margin bubbles for comments + redlines.
 *
 * Rendered inside `.editor-canvas` (position: relative). Each bubble is
 * absolutely positioned in the right margin, vertically aligned with the
 * first character of the marked text range in the document.
 *
 * Behavior:
 *   - Comment bubble: author + body. On hover → tick to resolve.
 *   - Redline bubble: author + "Add: text" or "Delete: text".
 *     On hover → tick (accept) + cross (reject).
 *   - Resolving/accepting/rejecting plays a fade-out animation before removal.
 *   - Clicking a bubble sets it as active (highlighted).
 *   - When the annotations panel is open (`panelOpen`) bubbles are hidden.
 *
 * Overlap prevention (two-pass layout):
 *   Pass 1 — `recalculate()`: compute raw top positions from mark locations in
 *     the editor DOM. Apply an initial de-overlap pass as a rough estimate.
 *   Pass 2 — `useLayoutEffect`: after bubbles are rendered, measure each
 *     bubble's actual clientHeight and re-run the de-overlap pass using real
 *     heights. Updates positions synchronously before paint.
 *
 * DESIGN.md compliance:
 *   - bg-white card, border-border, shadow-sm, rounded-xl
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 */

import { useEffect, useLayoutEffect, useState, useRef, useCallback } from "react";
import type { Editor } from "@tiptap/react";
import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Comment } from "./hooks/useComments";
import type { Redline } from "./hooks/useRedlines";

// ─── Types ────────────────────────────────────────────────────────────────────

interface BubblePosition {
  id: string;
  type: "comment" | "redline";
  top: number;
  left: number;
}

interface InlineAnnotationBubblesProps {
  editor: Editor | null;
  comments: Comment[];
  redlines: Redline[];
  activeAnnotationId: string | null;
  onSetActive: (id: string | null, type: "comment" | "redline") => void;
  // Comment actions
  onResolveComment: (commentId: string, resolved: boolean) => Promise<void>;
  // Redline actions
  onAcceptRedline: (redlineId: string) => Promise<void>;
  onRejectRedline: (redlineId: string) => Promise<void>;
  /**
   * When true (annotations panel is open) the margin bubbles are hidden.
   * The panel itself shows the full annotation list, so the bubbles would
   * be redundant and would overlap with the panel chrome.
   */
  panelOpen?: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatTimestamp(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return "Just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function AuthorAvatar({ name }: { name: string }) {
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[9px] font-semibold text-primary-foreground">
      {initials}
    </div>
  );
}

// ─── Position calculator ──────────────────────────────────────────────────────

function findMarkPosition(
  editor: Editor,
  markName: string,
  attrName: string,
  attrValue: string
): number | null {
  const { doc } = editor.state;
  const markType = editor.state.schema.marks[markName];
  if (!markType) return null;

  let foundPos: number | null = null;
  doc.descendants((node, pos) => {
    if (foundPos !== null) return false; // stop early
    if (!node.isText) return;
    const mark = node.marks.find(
      (m) => m.type === markType && m.attrs[attrName] === attrValue
    );
    if (mark) {
      foundPos = pos;
      return false;
    }
  });
  return foundPos;
}

function getCanvasRelativePosition(
  editor: Editor,
  docPos: number
): { top: number; left: number } | null {
  try {
    const view = editor.view;
    const coords = view.coordsAtPos(docPos);

    const domAtPos = view.domAtPos(docPos);
    const selNode =
      domAtPos.node instanceof HTMLElement
        ? domAtPos.node
        : domAtPos.node.parentElement;
    if (!selNode) return null;

    const page = selNode.closest(".editor-page") as HTMLElement | null;
    const canvas = page?.closest(".editor-canvas") as HTMLElement | null;
    if (!page || !canvas) return null;

    const canvasRect = canvas.getBoundingClientRect();
    const pageRect = page.getBoundingClientRect();

    const top = coords.top - canvasRect.top + canvas.scrollTop;
    const left = pageRect.right - canvasRect.left + 12;

    return { top, left };
  } catch {
    return null;
  }
}

// ─── De-overlap pass ──────────────────────────────────────────────────────────

/**
 * Given a sorted array of positions (each with an optional `height`),
 * push each bubble down so it clears the previous one by GAP_PX.
 */
const GAP_PX = 4;
const FALLBACK_HEIGHT = 110;

function deOverlap(
  positions: Array<BubblePosition & { height?: number }>
): Array<BubblePosition & { height?: number }> {
  const sorted = [...positions].sort((a, b) => a.top - b.top);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1]!;
    const curr = sorted[i]!;
    const prevBottom = prev.top + (prev.height ?? FALLBACK_HEIGHT) + GAP_PX;
    if (curr.top < prevBottom) {
      curr.top = prevBottom;
    }
  }
  return sorted;
}

// ─── Single Bubble ────────────────────────────────────────────────────────────

function CommentBubble({
  comment,
  isActive,
  style,
  bubbleId,
  isDismissing,
  onSetActive,
  onResolve,
}: {
  comment: Comment;
  isActive: boolean;
  style: React.CSSProperties;
  bubbleId: string;
  isDismissing: boolean;
  onSetActive: () => void;
  onResolve: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const firstThread = comment.threads[0];

  return (
    <div
      data-bubble-id={bubbleId}
      className={cn(
        "absolute z-20 w-[312px] rounded-xl border border-border px-3 py-2.5 shadow-sm cursor-pointer",
        "transition-all duration-200",
        comment.visibility === "external"
          ? "bg-[oklch(0.99_0.01_70)]"
          : "bg-[oklch(0.99_0.01_250)]",
        isActive && "ring-1 ring-ring shadow-md",
        isDismissing && "bubble-dismiss",
      )}
      style={style}
      onClick={onSetActive}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Header row: avatar + name + timestamp + resolve button */}
      <div className="flex items-center gap-2">
        <AuthorAvatar name={comment.authorDisplayName} />
        <div className="min-w-0 flex-1">
          <span className="text-xs font-medium text-foreground truncate block">
            {comment.authorDisplayName}
          </span>
          <span className="text-[10px] text-foreground/30">
            {formatTimestamp(comment.createdAt)}
          </span>
        </div>
        {/* Resolve tick — visible on hover */}
        {hovered && !isDismissing && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onResolve();
            }}
            aria-label="Resolve comment"
            className="rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-primary transition-colors"
          >
            <Check size={14} />
          </button>
        )}
      </div>
      {/* Body */}
      {firstThread && (
        <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed line-clamp-3">
          {firstThread.body}
        </p>
      )}
    </div>
  );
}

function RedlineBubble({
  redline,
  isActive,
  style,
  bubbleId,
  isDismissing,
  onSetActive,
  onAccept,
  onReject,
}: {
  redline: Redline;
  isActive: boolean;
  style: React.CSSProperties;
  bubbleId: string;
  isDismissing: boolean;
  onSetActive: () => void;
  onAccept: () => void;
  onReject: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const isInsert = redline.changeType === "insert";
  const label = isInsert ? "Add" : "Delete";
  const text = isInsert
    ? redline.proposedText
    : redline.originalText ?? redline.proposedText;

  return (
    <div
      data-bubble-id={bubbleId}
      className={cn(
        "absolute z-20 w-[312px] rounded-xl border border-border bg-white px-3 py-2.5 shadow-sm cursor-pointer",
        "transition-all duration-200",
        isActive && "ring-1 ring-ring shadow-md",
        isDismissing && "bubble-dismiss",
      )}
      style={style}
      onClick={onSetActive}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Header row */}
      <div className="flex items-center gap-2">
        <AuthorAvatar name={redline.authorDisplayName} />
        <div className="min-w-0 flex-1">
          <span className="text-xs font-medium text-foreground truncate block">
            {redline.authorDisplayName}
          </span>
          <span className="text-[10px] text-foreground/30">
            {formatTimestamp(redline.createdAt)}
          </span>
        </div>
        {/* Accept / Reject — visible on hover */}
        {hovered && !isDismissing && (
          <div className="flex items-center gap-0.5">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onAccept();
              }}
              aria-label="Accept suggestion"
              className="rounded p-0.5 text-muted-foreground hover:bg-[#dcfce7] hover:text-[#166534] transition-colors"
            >
              <Check size={14} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onReject();
              }}
              aria-label="Reject suggestion"
              className="rounded p-0.5 text-muted-foreground hover:bg-[#fee2e2] hover:text-[#991b1b] transition-colors"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </div>
      {/* Body: "Add: text" or "Delete: text" */}
      <p className="mt-1.5 text-xs leading-relaxed">
        <span
          className={cn(
            "font-medium",
            isInsert ? "text-[#166534]" : "text-[#991b1b]"
          )}
        >
          {label}:
        </span>{" "}
        <span className="text-muted-foreground">
          &ldquo;{text}&rdquo;
        </span>
      </p>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export function InlineAnnotationBubbles({
  editor,
  comments,
  redlines,
  activeAnnotationId,
  onSetActive,
  onResolveComment,
  onAcceptRedline,
  onRejectRedline,
  panelOpen = false,
}: InlineAnnotationBubblesProps) {
  const [renderPositions, setRenderPositions] = useState<Array<BubblePosition & { height?: number }>>([]);
  const [needsMeasure, setNeedsMeasure] = useState(false);
  // Track IDs being dismissed. Use both state (for re-renders) and ref
  // (so recalculate can read it without adding it to its dependency array).
  const [dismissingIds, setDismissingIds] = useState<Set<string>>(new Set());
  const dismissingRef = useRef<Set<string>>(new Set());
  // Snapshot of positions for dismissing bubbles — preserved across recalculations
  // so the bubble stays visible at its last position during the fade-out animation.
  const dismissPositionsRef = useRef<Map<string, BubblePosition & { height?: number }>>(new Map());

  const containerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  // ── Dismiss animation handler ──────────────────────────────────────────────
  const dismissBubble = useCallback(
    (id: string, action: () => Promise<void>) => {
      // Snapshot the current position of this bubble before it gets recalculated away.
      setRenderPositions((prev) => {
        const bp = prev.find((p) => p.id === id);
        if (bp) dismissPositionsRef.current.set(id, bp);
        return prev;
      });
      dismissingRef.current = new Set(dismissingRef.current).add(id);
      setDismissingIds(new Set(dismissingRef.current));

      setTimeout(async () => {
        await action();
        dismissingRef.current.delete(id);
        dismissPositionsRef.current.delete(id);
        setDismissingIds(new Set(dismissingRef.current));
      }, 250);
    },
    []
  );

  // ── Pass 1: compute raw positions from editor DOM ──────────────────────────

  const recalculate = useCallback(() => {
    if (!editor || editor.isDestroyed) {
      setRenderPositions([]);
      return;
    }

    const newPositions: BubblePosition[] = [];

    // Open comments (not resolved)
    for (const c of comments) {
      if (c.resolvedAt !== null) continue;
      const pos = findMarkPosition(editor, "commentMark", "commentId", c.anchorMarkId);
      if (pos === null) continue;
      const coords = getCanvasRelativePosition(editor, pos);
      if (!coords) continue;
      newPositions.push({ id: c.id, type: "comment", ...coords });
    }

    // Pending redlines
    for (const r of redlines) {
      if (r.status !== "pending") continue;
      const markName = r.changeType === "insert" ? "insertionMark" : "deletionMark";
      const pos = findMarkPosition(editor, markName, "redlineId", r.markId);
      if (pos === null) continue;
      const coords = getCanvasRelativePosition(editor, pos);
      if (!coords) continue;
      newPositions.push({ id: r.id, type: "redline", ...coords });
    }

    // Merge back positions for bubbles currently playing dismiss animation.
    // These were removed from comments/redlines data but need to stay visible
    // at their last known position until the animation completes.
    for (const [id, savedPos] of dismissPositionsRef.current) {
      if (!newPositions.some((p) => p.id === id)) {
        newPositions.push(savedPos);
      }
    }

    // Initial de-overlap pass using FALLBACK_HEIGHT. Elements render from
    // this so they exist in the DOM for useLayoutEffect to measure.
    setRenderPositions(deOverlap(newPositions));
    setNeedsMeasure(true);
  }, [editor, comments, redlines]);

  // ── Pass 2: measure actual heights after render and re-run de-overlap ───────

  useLayoutEffect(() => {
    if (!needsMeasure || !containerRef.current || renderPositions.length === 0) {
      return;
    }

    const withHeights = renderPositions.map((bp) => {
      const el = containerRef.current!.querySelector(
        `[data-bubble-id="${CSS.escape(bp.id)}"]`
      ) as HTMLElement | null;
      return { ...bp, height: el?.offsetHeight ?? FALLBACK_HEIGHT };
    });

    const adjusted = deOverlap(withHeights);

    // Only update if positions actually changed (avoid infinite loop).
    const changed = adjusted.some(
      (a, i) => a.top !== renderPositions[i]?.top
    );
    if (changed) {
      setRenderPositions(adjusted);
    }
    setNeedsMeasure(false);
  }, [needsMeasure, renderPositions]);

  // ── Recalculate on editor changes and scroll ───────────────────────────────

  useEffect(() => {
    if (!editor) return;

    const update = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(recalculate);
    };

    editor.on("transaction", update);
    update(); // initial calc

    let canvas: HTMLElement | null = null;
    try {
      const dom = editor.view.dom;
      canvas = dom.closest(".editor-canvas") as HTMLElement | null;
    } catch {
      // editor not mounted yet
    }
    if (canvas) {
      canvas.addEventListener("scroll", update, { passive: true });
    }

    return () => {
      editor.off("transaction", update);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (canvas) canvas.removeEventListener("scroll", update);
    };
  }, [editor, recalculate]);

  useEffect(() => {
    recalculate();
  }, [recalculate]);

  if (renderPositions.length === 0 || panelOpen) return null;

  return (
    <div ref={containerRef} className="contents">
      {renderPositions.map((bp) => {
        const isDismissing = dismissingIds.has(bp.id);

        if (bp.type === "comment") {
          const comment = comments.find((c) => c.id === bp.id);
          if (!comment) return null;
          return (
            <CommentBubble
              key={`comment-${bp.id}`}
              comment={comment}
              bubbleId={bp.id}
              isActive={activeAnnotationId === bp.id}
              isDismissing={isDismissing}
              style={{ top: `${bp.top}px`, left: `${bp.left}px` }}
              onSetActive={() => onSetActive(bp.id, "comment")}
              onResolve={() => {
                dismissBubble(bp.id, async () => {
                  await onResolveComment(bp.id, true);
                  if (editor) {
                    editor.commands.unsetCommentMark({ commentId: comment.anchorMarkId });
                  }
                });
              }}
            />
          );
        }

        if (bp.type === "redline") {
          const redline = redlines.find((r) => r.id === bp.id);
          if (!redline) return null;
          return (
            <RedlineBubble
              key={`redline-${bp.id}`}
              redline={redline}
              bubbleId={bp.id}
              isActive={activeAnnotationId === bp.id}
              isDismissing={isDismissing}
              style={{ top: `${bp.top}px`, left: `${bp.left}px` }}
              onSetActive={() => onSetActive(bp.id, "redline")}
              onAccept={() => {
                dismissBubble(bp.id, () => onAcceptRedline(bp.id));
              }}
              onReject={() => {
                dismissBubble(bp.id, () => onRejectRedline(bp.id));
              }}
            />
          );
        }

        return null;
      })}
    </div>
  );
}
