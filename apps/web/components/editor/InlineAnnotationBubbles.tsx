"use client";

/**
 * InlineAnnotationBubbles — persistent margin bubbles for comments + redlines.
 *
 * Rendered inside `.editor-canvas` (position: relative). Each bubble is
 * absolutely positioned in the right margin, vertically aligned with the
 * first character of the marked text range in the document.
 *
 * Behavior:
 *   - Comment bubble: author + body. On hover -> tick to resolve.
 *   - Redline bubble: author + "Add: text" or "Delete: text".
 *     On hover -> tick (accept) + cross (reject).
 *   - Active bubble (clicked or mark clicked): tick/cross always visible,
 *     existing replies shown, inline reply input at the bottom.
 *   - Clicking a bubble scrolls the editor to the marked text.
 *   - When a mark is clicked in the editor, the corresponding bubble
 *     scrolls into view.
 *   - Resolving/accepting/rejecting plays a fade-out animation before removal.
 *   - When the annotations panel is open (`panelOpen`) bubbles are hidden.
 *
 * Responsive:
 *   - >= 1440px viewport: bubbles shown at 468px width in the right margin.
 *   - < 1440px viewport: bubbles hidden. Clicking a mark opens a bottom sheet
 *     with the full annotation (replies, reply input, actions).
 *
 * Overlap prevention (two-pass layout):
 *   Pass 1 -- `recalculate()`: compute raw top positions from mark locations in
 *     the editor DOM. Apply an initial de-overlap pass as a rough estimate.
 *   Pass 2 -- `useLayoutEffect`: after bubbles are rendered, measure each
 *     bubble's actual clientHeight and re-run the de-overlap pass using real
 *     heights. Updates positions synchronously before paint.
 *
 * DESIGN.md compliance:
 *   - bg-white card, border-border, shadow-sm, rounded-xl
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 */

import {
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  useCallback,
} from "react";
import type { Editor } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { Check, X, CornerDownRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Comment, CommentThread } from "./hooks/useComments";
import type { Redline, RedlineThread } from "./hooks/useRedlines";

// ---- Types ----------------------------------------------------------------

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
  onReplyComment: (
    commentId: string,
    body: string,
    visibility?: "internal" | "external"
  ) => Promise<void>;
  // Redline actions
  onAcceptRedline: (redlineId: string) => Promise<void>;
  onRejectRedline: (redlineId: string) => Promise<void>;
  onReplyRedline: (
    redlineId: string,
    body: string,
    visibility?: "internal" | "external"
  ) => Promise<void>;
  /**
   * When true (annotations panel is open) the margin bubbles are hidden.
   * The panel itself shows the full annotation list, so the bubbles would
   * be redundant and would overlap with the panel chrome.
   */
  panelOpen?: boolean;
}

// ---- Helpers ---------------------------------------------------------------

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

// ---- Position calculator ---------------------------------------------------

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

// ---- De-overlap pass -------------------------------------------------------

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

// ---- Scroll alignment helpers -----------------------------------------------

/**
 * Scroll the editor canvas so the mark is visible and place the cursor there.
 * Used when clicking a bubble — the bubble snaps to the mark's Y via
 * activeTopOverride, and this scrolls the canvas to bring both into view.
 */
function scrollCanvasToAlignMark(
  editor: Editor,
  markName: string,
  attrName: string,
  attrValue: string
) {
  const pos = findMarkPosition(editor, markName, attrName, attrValue);
  if (pos === null) return;

  // Place the cursor at the mark position and scroll into view
  try {
    const { tr } = editor.state;
    const selection = TextSelection.create(editor.state.doc, pos);
    editor.view.dispatch(tr.setSelection(selection).scrollIntoView());
    editor.view.focus();
  } catch {
    // Fallback: manual scroll
    try {
      const coords = editor.view.coordsAtPos(pos);
      const canvas = editor.view.dom.closest(".editor-canvas") as HTMLElement | null;
      if (!canvas || !coords) return;

      const canvasRect = canvas.getBoundingClientRect();
      const targetTop = coords.top - canvasRect.top + canvas.scrollTop - canvasRect.height / 3;
      canvas.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
      editor.view.focus();
    } catch {
      // editor not mounted
    }
  }
}


// ---- Reply thread display --------------------------------------------------

function ThreadReplies({
  threads,
}: {
  threads: Array<CommentThread | RedlineThread>;
}) {
  if (threads.length === 0) return null;

  return (
    <div className="mt-2 space-y-2 border-t border-border/50 pt-2">
      {threads.map((reply) => (
        <div key={reply.id} className="flex gap-2">
          <CornerDownRight
            size={12}
            className="mt-0.5 shrink-0 text-muted-foreground/50"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[10px] font-medium text-foreground">
                {reply.authorDisplayName}
              </span>
              <span className="text-[10px] text-foreground/30">
                {formatTimestamp(reply.createdAt)}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {reply.body}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---- Reply input -----------------------------------------------------------

function ReplyInput({
  onSubmit,
}: {
  onSubmit: (body: string) => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async () => {
    const trimmed = value.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed);
      setValue("");
    } finally {
      setSubmitting(false);
    }
  };

  // Auto-focus when mounted
  useEffect(() => {
    // Small delay to avoid stealing focus from the bubble click itself
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, []);

  return (
    <div className="mt-2 border-t border-border/50 pt-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
        className="flex items-center gap-1.5"
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Write a reply..."
          disabled={submitting}
          className="h-7 flex-1 rounded-md border border-border bg-background px-2 text-xs text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        />
        <button
          type="submit"
          disabled={!value.trim() || submitting}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-30"
          aria-label="Send reply"
        >
          <CornerDownRight size={14} />
        </button>
      </form>
    </div>
  );
}

// ---- Single Bubble ---------------------------------------------------------

function CommentBubble({
  comment,
  isActive,
  style,
  bubbleId,
  isDismissing,
  onSetActive,
  onResolve,
  onReply,
}: {
  comment: Comment;
  isActive: boolean;
  style: React.CSSProperties;
  bubbleId: string;
  isDismissing: boolean;
  onSetActive: () => void;
  onResolve: () => void;
  onReply: (body: string) => Promise<void>;
}) {
  const [hovered, setHovered] = useState(false);
  const firstThread = comment.threads[0];
  // Replies are all threads after the first (which is the original comment body)
  const replies = comment.threads.slice(1);
  const showActions = isActive || hovered;

  return (
    <div
      data-bubble-id={bubbleId}
      className={cn(
        "annotation-bubble absolute z-20 rounded-xl border border-border px-3 py-2.5 shadow-sm cursor-pointer",
        "transition-all duration-200",
        comment.visibility === "external"
          ? "bg-[oklch(0.99_0.01_70)]"
          : "bg-[oklch(0.99_0.01_250)]",
        isActive && "ring-1 ring-ring shadow-md",
        isDismissing && "bubble-dismiss"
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
        {/* Resolve tick -- visible on hover or when active */}
        {showActions && !isDismissing && (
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
      {/* Active state: show replies + reply input */}
      {isActive && !isDismissing && (
        <>
          <ThreadReplies threads={replies} />
          <ReplyInput onSubmit={onReply} />
        </>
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
  onReply,
}: {
  redline: Redline;
  isActive: boolean;
  style: React.CSSProperties;
  bubbleId: string;
  isDismissing: boolean;
  onSetActive: () => void;
  onAccept: () => void;
  onReject: () => void;
  onReply: (body: string) => Promise<void>;
}) {
  const [hovered, setHovered] = useState(false);
  const isInsert = redline.changeType === "insert";
  const label = isInsert ? "Add" : "Delete";
  const text = isInsert
    ? redline.proposedText
    : redline.originalText ?? redline.proposedText;
  const showActions = isActive || hovered;

  return (
    <div
      data-bubble-id={bubbleId}
      className={cn(
        "annotation-bubble absolute z-20 rounded-xl border border-border bg-white px-3 py-2.5 shadow-sm cursor-pointer",
        "transition-all duration-200",
        isActive && "ring-1 ring-ring shadow-md",
        isDismissing && "bubble-dismiss"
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
        {/* Accept / Reject -- visible on hover or when active */}
        {showActions && !isDismissing && (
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
      {/* Active state: show replies + reply input */}
      {isActive && !isDismissing && (
        <>
          <ThreadReplies threads={redline.threads} />
          <ReplyInput onSubmit={onReply} />
        </>
      )}
    </div>
  );
}

// ---- Bottom Sheet (small screens) ------------------------------------------

function AnnotationBottomSheet({
  editor,
  comment,
  redline,
  onClose,
  onResolveComment,
  onReplyComment,
  onAcceptRedline,
  onRejectRedline,
  onReplyRedline,
}: {
  editor: Editor | null;
  comment: Comment | null;
  redline: Redline | null;
  onClose: () => void;
  onResolveComment: (commentId: string, resolved: boolean) => Promise<void>;
  onReplyComment: (
    commentId: string,
    body: string,
    visibility?: "internal" | "external"
  ) => Promise<void>;
  onAcceptRedline: (redlineId: string) => Promise<void>;
  onRejectRedline: (redlineId: string) => Promise<void>;
  onReplyRedline: (
    redlineId: string,
    body: string,
    visibility?: "internal" | "external"
  ) => Promise<void>;
}) {
  const sheetRef = useRef<HTMLDivElement>(null);

  // Close on Escape
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [onClose]);

  if (!comment && !redline) return null;

  const handleBackdropClick = (e: React.MouseEvent) => {
    if (e.target === e.currentTarget) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/20 backdrop-blur-[1px]"
      onClick={handleBackdropClick}
    >
      <div
        ref={sheetRef}
        className="w-full max-w-xl animate-in slide-in-from-bottom-4 rounded-t-2xl border border-b-0 border-border bg-white px-5 pb-6 pt-3 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-border" />

        {comment && (
          <div>
            {/* Header */}
            <div className="flex items-center gap-2">
              <AuthorAvatar name={comment.authorDisplayName} />
              <div className="min-w-0 flex-1">
                <span className="text-sm font-medium text-foreground">
                  {comment.authorDisplayName}
                </span>
                <span className="ml-2 text-xs text-foreground/30">
                  {formatTimestamp(comment.createdAt)}
                </span>
              </div>
              <button
                onClick={async () => {
                  await onResolveComment(comment.id, true);
                  if (editor && !editor.isDestroyed) {
                    editor.commands.unsetCommentMark({
                      commentId: comment.anchorMarkId,
                    });
                  }
                  onClose();
                }}
                aria-label="Resolve comment"
                className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-primary transition-colors"
              >
                <Check size={16} />
              </button>
            </div>
            {/* Body */}
            {comment.threads[0] && (
              <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                {comment.threads[0].body}
              </p>
            )}
            {/* Replies */}
            <ThreadReplies threads={comment.threads.slice(1)} />
            {/* Reply input */}
            <ReplyInput
              onSubmit={(body) => onReplyComment(comment.id, body)}
            />
          </div>
        )}

        {redline && (
          <div>
            {/* Header */}
            <div className="flex items-center gap-2">
              <AuthorAvatar name={redline.authorDisplayName} />
              <div className="min-w-0 flex-1">
                <span className="text-sm font-medium text-foreground">
                  {redline.authorDisplayName}
                </span>
                <span className="ml-2 text-xs text-foreground/30">
                  {formatTimestamp(redline.createdAt)}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => {
                    onAcceptRedline(redline.id);
                    onClose();
                  }}
                  aria-label="Accept suggestion"
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-[#dcfce7] hover:text-[#166534] transition-colors"
                >
                  <Check size={16} />
                </button>
                <button
                  onClick={() => {
                    onRejectRedline(redline.id);
                    onClose();
                  }}
                  aria-label="Reject suggestion"
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-[#fee2e2] hover:text-[#991b1b] transition-colors"
                >
                  <X size={16} />
                </button>
              </div>
            </div>
            {/* Body */}
            <p className="mt-2 text-sm leading-relaxed">
              <span
                className={cn(
                  "font-medium",
                  redline.changeType === "insert"
                    ? "text-[#166534]"
                    : "text-[#991b1b]"
                )}
              >
                {redline.changeType === "insert" ? "Add" : "Delete"}:
              </span>{" "}
              <span className="text-muted-foreground">
                &ldquo;
                {redline.changeType === "insert"
                  ? redline.proposedText
                  : redline.originalText ?? redline.proposedText}
                &rdquo;
              </span>
            </p>
            {/* Replies */}
            <ThreadReplies threads={redline.threads} />
            {/* Reply input */}
            <ReplyInput
              onSubmit={(body) => onReplyRedline(redline.id, body)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

// ---- Main component --------------------------------------------------------

export function InlineAnnotationBubbles({
  editor,
  comments,
  redlines,
  activeAnnotationId,
  onSetActive,
  onResolveComment,
  onReplyComment,
  onAcceptRedline,
  onRejectRedline,
  onReplyRedline,
  panelOpen = false,
}: InlineAnnotationBubblesProps) {
  const [renderPositions, setRenderPositions] = useState<
    Array<BubblePosition & { height?: number }>
  >([]);
  const [needsMeasure, setNeedsMeasure] = useState(false);
  // Track IDs being dismissed. Use both state (for re-renders) and ref
  // (so recalculate can read it without adding it to its dependency array).
  const [dismissingIds, setDismissingIds] = useState<Set<string>>(new Set());
  const dismissingRef = useRef<Set<string>>(new Set());
  // Snapshot of positions for dismissing bubbles -- preserved across recalculations
  // so the bubble stays visible at its last position during the fade-out animation.
  const dismissPositionsRef = useRef<
    Map<string, BubblePosition & { height?: number }>
  >(new Map());

  const containerRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number | null>(null);

  // Responsive: detect whether we're on a wide screen (>= 1440px)
  const [isWideScreen, setIsWideScreen] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1440px)");
    setIsWideScreen(mq.matches);
    const handler = (e: MediaQueryListEvent) => setIsWideScreen(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Bottom sheet state for small screens
  const [bottomSheetAnnotation, setBottomSheetAnnotation] = useState<{
    type: "comment" | "redline";
    id: string;
  } | null>(null);

  // ---- Dismiss animation handler -------------------------------------------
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

  // ---- Pass 1: compute raw positions from editor DOM -----------------------

  const recalculate = useCallback(() => {
    if (!editor || editor.isDestroyed) {
      setRenderPositions([]);
      return;
    }

    const newPositions: BubblePosition[] = [];

    // Open comments (not resolved)
    for (const c of comments) {
      if (c.resolvedAt !== null) continue;
      const pos = findMarkPosition(
        editor,
        "commentMark",
        "commentId",
        c.anchorMarkId
      );
      if (pos === null) continue;
      const coords = getCanvasRelativePosition(editor, pos);
      if (!coords) continue;
      newPositions.push({ id: c.id, type: "comment", ...coords });
    }

    // Pending redlines
    for (const r of redlines) {
      if (r.status !== "pending") continue;
      const markName =
        r.changeType === "insert" ? "insertionMark" : "deletionMark";
      const pos = findMarkPosition(editor, markName, "redlineId", r.markId);
      if (pos === null) continue;
      const coords = getCanvasRelativePosition(editor, pos);
      if (!coords) continue;
      newPositions.push({ id: r.id, type: "redline", ...coords });
    }

    // Merge back positions for bubbles currently playing dismiss animation.
    for (const [id, savedPos] of dismissPositionsRef.current) {
      if (!newPositions.some((p) => p.id === id)) {
        newPositions.push(savedPos);
      }
    }

    // Initial de-overlap pass using FALLBACK_HEIGHT.
    setRenderPositions(deOverlap(newPositions));
    setNeedsMeasure(true);
  }, [editor, comments, redlines]);

  // ---- Pass 2: measure actual heights and re-run de-overlap ----------------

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

  // ---- Recalculate on editor changes and scroll ----------------------------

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

  // ---- Align active bubble with its mark ------------------------------------
  // When an annotation becomes active (mark clicked or bubble clicked), we
  // compute the mark's raw Y position (before de-overlap) and override the
  // active bubble's `top` to match. This ensures mark and bubble sit at
  // the same eye level. The override is stored separately so it doesn't
  // interfere with the de-overlap pass for other bubbles.
  const [activeTopOverride, setActiveTopOverride] = useState<number | null>(null);

  useEffect(() => {
    if (!activeAnnotationId || !editor || editor.isDestroyed) {
      setActiveTopOverride(null);
      return;
    }

    // Find the mark's raw canvas-relative Y for the active annotation
    const comment = comments.find((c) => c.id === activeAnnotationId);
    const redline = redlines.find((r) => r.id === activeAnnotationId);

    let markTop: number | null = null;

    if (comment) {
      const pos = findMarkPosition(editor, "commentMark", "commentId", comment.anchorMarkId);
      if (pos !== null) {
        const coords = getCanvasRelativePosition(editor, pos);
        if (coords) markTop = coords.top;
      }
    } else if (redline) {
      const markName = redline.changeType === "insert" ? "insertionMark" : "deletionMark";
      const pos = findMarkPosition(editor, markName, "redlineId", redline.markId);
      if (pos !== null) {
        const coords = getCanvasRelativePosition(editor, pos);
        if (coords) markTop = coords.top;
      }
    }

    setActiveTopOverride(markTop);

    // Scroll the bubble into view after positioning
    if (markTop !== null) {
      const t = setTimeout(() => {
        const bubbleEl = containerRef.current?.querySelector(
          `[data-bubble-id="${CSS.escape(activeAnnotationId)}"]`
        ) as HTMLElement | null;
        if (bubbleEl) {
          bubbleEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      }, 50);
      return () => clearTimeout(t);
    }
  }, [activeAnnotationId, editor, comments, redlines]);

  // ---- Handle mark click on small screens -> open bottom sheet -------------
  // On small screens, when a mark is clicked in the editor, the
  // ContractEditor sets activeAnnotationId. We detect this and open the
  // bottom sheet instead of relying on bubbles.
  useEffect(() => {
    if (isWideScreen || !activeAnnotationId) return;

    // Determine if it's a comment or redline
    const comment = comments.find((c) => c.id === activeAnnotationId);
    if (comment) {
      setBottomSheetAnnotation({ type: "comment", id: comment.id });
      return;
    }
    const redline = redlines.find((r) => r.id === activeAnnotationId);
    if (redline) {
      setBottomSheetAnnotation({ type: "redline", id: redline.id });
    }
  }, [activeAnnotationId, isWideScreen, comments, redlines]);

  // ---- Bubble click handler --------------------------------------------------
  // Sets the annotation as active. The activeTopOverride effect will snap
  // the bubble to the mark's Y. We also place the cursor at the mark and
  // scroll it into view so both mark and bubble are visible at the same level.
  const handleBubbleClick = useCallback(
    (id: string, type: "comment" | "redline") => {
      onSetActive(id, type);

      if (!editor) return;

      if (type === "comment") {
        const comment = comments.find((c) => c.id === id);
        if (comment) {
          scrollCanvasToAlignMark(
            editor,
            "commentMark",
            "commentId",
            comment.anchorMarkId
          );
        }
      } else {
        const redline = redlines.find((r) => r.id === id);
        if (redline) {
          const markName =
            redline.changeType === "insert" ? "insertionMark" : "deletionMark";
          scrollCanvasToAlignMark(
            editor,
            markName,
            "redlineId",
            redline.markId
          );
        }
      }
    },
    [editor, comments, redlines, onSetActive]
  );

  // ---- Bottom sheet --------------------------------------------------------
  const bottomSheetComment =
    bottomSheetAnnotation?.type === "comment"
      ? comments.find((c) => c.id === bottomSheetAnnotation.id) ?? null
      : null;
  const bottomSheetRedline =
    bottomSheetAnnotation?.type === "redline"
      ? redlines.find((r) => r.id === bottomSheetAnnotation.id) ?? null
      : null;

  // ---- Render --------------------------------------------------------------

  // On small screens, only render the bottom sheet (no margin bubbles)
  if (!isWideScreen) {
    return (
      <AnnotationBottomSheet
        editor={editor}
        comment={bottomSheetComment}
        redline={bottomSheetRedline}
        onClose={() => {
          setBottomSheetAnnotation(null);
          onSetActive(null, "comment");
        }}
        onResolveComment={onResolveComment}
        onReplyComment={onReplyComment}
        onAcceptRedline={onAcceptRedline}
        onRejectRedline={onRejectRedline}
        onReplyRedline={onReplyRedline}
      />
    );
  }

  if (renderPositions.length === 0 || panelOpen) return null;

  return (
    <div ref={containerRef} className="contents">
      {renderPositions.map((bp) => {
        const isDismissing = dismissingIds.has(bp.id);
        const isThisActive = activeAnnotationId === bp.id;
        // When active, override top to align with mark position
        const top = isThisActive && activeTopOverride !== null ? activeTopOverride : bp.top;

        if (bp.type === "comment") {
          const comment = comments.find((c) => c.id === bp.id);
          if (!comment) return null;
          return (
            <CommentBubble
              key={`comment-${bp.id}`}
              comment={comment}
              bubbleId={bp.id}
              isActive={isThisActive}
              isDismissing={isDismissing}
              style={{ top: `${top}px`, left: `${bp.left}px` }}
              onSetActive={() => handleBubbleClick(bp.id, "comment")}
              onResolve={() => {
                dismissBubble(bp.id, async () => {
                  await onResolveComment(bp.id, true);
                  if (editor) {
                    editor.commands.unsetCommentMark({
                      commentId: comment.anchorMarkId,
                    });
                  }
                });
              }}
              onReply={(body) => onReplyComment(comment.id, body)}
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
              isActive={isThisActive}
              isDismissing={isDismissing}
              style={{ top: `${top}px`, left: `${bp.left}px` }}
              onSetActive={() => handleBubbleClick(bp.id, "redline")}
              onAccept={() => {
                dismissBubble(bp.id, () => onAcceptRedline(bp.id));
              }}
              onReject={() => {
                dismissBubble(bp.id, () => onRejectRedline(bp.id));
              }}
              onReply={(body) => onReplyRedline(redline.id, body)}
            />
          );
        }

        return null;
      })}
    </div>
  );
}
