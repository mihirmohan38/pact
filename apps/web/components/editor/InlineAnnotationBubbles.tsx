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
 *   - Clicking a bubble smoothly scrolls the editor to the marked text.
 *   - Resolving/accepting/rejecting plays a fade-out animation before removal.
 *   - When the annotations panel is open (`panelOpen`) bubbles are hidden.
 *
 * Design:
 *   - Frosted glass (semi-transparent bg + backdrop-blur), no border, no shadow
 *   - Internal comments: faint blue tint. External: faint amber tint.
 *   - Replies shown as full avatar blocks when active
 *   - Long text truncated at 3 lines with "Show more" / "Show less"
 *
 * Responsive:
 *   - >= 1440px viewport: bubbles in the right margin.
 *   - < 1440px viewport: bottom sheet on mark click.
 *
 * Overlap prevention (two-pass layout):
 *   Pass 1 -- `recalculate()`: compute raw top positions from mark locations.
 *   Pass 2 -- `useLayoutEffect`: measure actual heights, re-run de-overlap.
 *
 * DESIGN.md compliance:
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
import { Check, X, Lock, Globe, AlertTriangle, CheckCircle2, MinusCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Comment, CommentThread } from "./hooks/useComments";
import type { Redline, RedlineThread } from "./hooks/useRedlines";
import type { TriageCategory, TriageItem } from "./hooks/useAiAnalysis";
import { VisibilitySegmentedControl } from "./VisibilitySegmentedControl";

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
  panelOpen?: boolean;
  /**
   * When true, the visibility toggle is hidden — external users always post
   * external replies (the API enforces it server-side).
   */
  isExternal?: boolean;
  /** AI triage data — maps redline markId → triage info. */
  triageMap?: Map<string, TriageItem & { category: TriageCategory }>;
  /** Clause focus mode: only show bubbles for these annotation mark IDs. */
  focusedAnnotationIds?: {
    commentIds: Set<string>;
    redlineMarkIds: Set<string>;
  } | null;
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

/** Deterministic avatar color from name. */
const AVATAR_COLORS = [
  "bg-primary",
  "bg-[oklch(0.55_0.15_250)]",
  "bg-[oklch(0.50_0.16_295)]",
  "bg-[oklch(0.55_0.15_30)]",
  "bg-[oklch(0.50_0.14_200)]",
] as const;

function avatarColorFromName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]!;
}

function AuthorAvatar({
  name,
  size = "md",
}: {
  name: string;
  size?: "sm" | "md";
}) {
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const colorClass = avatarColorFromName(name);

  return (
    <div
      className={cn(
        "shrink-0 flex items-center justify-center rounded-full font-semibold text-white select-none",
        size === "md" && "h-7 w-7 text-[10px]",
        size === "sm" && "h-5 w-5 text-[8px]",
        colorClass,
      )}
    >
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
    if (foundPos !== null) return false;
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
 * Smooth-scroll the editor canvas so the mark is visible and place the cursor
 * there. Avoids ProseMirror's built-in instant scrollIntoView for a smoother
 * experience when clicking bubbles.
 */
function scrollCanvasToAlignMark(
  editor: Editor,
  markName: string,
  attrName: string,
  attrValue: string
) {
  const pos = findMarkPosition(editor, markName, attrName, attrValue);
  if (pos === null) return;

  try {
    // Place cursor at the mark — without ProseMirror's instant scroll
    const { tr } = editor.state;
    const selection = TextSelection.create(editor.state.doc, pos);
    editor.view.dispatch(tr.setSelection(selection));

    const coords = editor.view.coordsAtPos(pos);
    const canvas = editor.view.dom.closest(
      ".editor-canvas"
    ) as HTMLElement | null;
    if (!canvas) {
      editor.view.focus();
      return;
    }

    const canvasRect = canvas.getBoundingClientRect();

    // Already comfortably in view? Skip scrolling.
    if (
      coords.top >= canvasRect.top + 100 &&
      coords.top <= canvasRect.bottom - 100
    ) {
      editor.view.focus();
      return;
    }

    const targetTop =
      coords.top - canvasRect.top + canvas.scrollTop - canvasRect.height / 3;
    canvas.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
    editor.view.focus();
  } catch {
    // editor not mounted
  }
}

// ---- Truncated text --------------------------------------------------------

function TruncatedText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const [needsTruncation, setNeedsTruncation] = useState(false);
  const measureRef = useRef<HTMLParagraphElement>(null);

  useLayoutEffect(() => {
    const el = measureRef.current;
    if (!el || expanded) return;
    setNeedsTruncation(el.scrollHeight > el.clientHeight + 1);
  }, [text, expanded]);

  return (
    <div>
      <p
        ref={measureRef}
        className={cn(
          "text-[13px] text-muted-foreground leading-relaxed",
          !expanded && "line-clamp-3",
        )}
      >
        {text}
      </p>
      {needsTruncation && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(!expanded);
          }}
          className="mt-0.5 text-xs font-medium text-primary hover:underline transition-colors"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}

// ---- Visibility badge -------------------------------------------------------

function VisibilityBadge({
  visibility,
}: {
  visibility: "internal" | "external";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-[10px] font-medium",
        visibility === "internal"
          ? "text-[oklch(0.45_0.15_250)]"
          : "text-[oklch(0.45_0.15_70)]",
      )}
    >
      {visibility === "internal" ? (
        <Lock size={9} strokeWidth={2.5} />
      ) : (
        <Globe size={9} strokeWidth={2.5} />
      )}
      {visibility === "internal" ? "Internal" : "Shared"}
    </span>
  );
}

// ---- Reply thread display --------------------------------------------------

function ThreadReplies({
  threads,
}: {
  threads: Array<CommentThread | RedlineThread>;
}) {
  if (threads.length === 0) return null;

  return (
    <div className="mt-3 space-y-3">
      {threads.map((reply) => (
        <div key={reply.id}>
          <div className="flex items-center gap-2.5">
            <AuthorAvatar name={reply.authorDisplayName} />
            <span className="text-[13px] font-semibold text-foreground truncate">
              {reply.authorDisplayName}
            </span>
            <span className="text-[11px] text-[var(--text-quaternary)] tabular-nums">
              {formatTimestamp(reply.createdAt)}
            </span>
            <span className="ml-auto shrink-0">
              <VisibilityBadge visibility={reply.visibility} />
            </span>
          </div>
          <div className="mt-1">
            <TruncatedText text={reply.body} />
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
  onSubmit: (body: string, visibility?: "internal" | "external") => Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [visibility, setVisibility] = useState<"internal" | "external">("internal");
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async () => {
    const trimmed = value.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onSubmit(trimmed, visibility);
      setValue("");
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    // Don't auto-focus — keep cursor in the editor so the user can continue
    // typing. The user can click the reply input when they want to reply.
  }, []);

  return (
    <div className="mt-3">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Write a reply..."
          disabled={submitting}
          className="h-8 w-full rounded-lg border border-[var(--border-default)] bg-white/80 px-3 text-xs text-foreground placeholder:text-[var(--text-quaternary)] focus:outline-none focus:ring-1 focus:ring-ring/30 disabled:opacity-50 transition-all"
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        />
      </form>
      <VisibilitySegmentedControl
        value={visibility}
        onChange={setVisibility}
        className="mt-2"
      />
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
  isExternal = false,
  className: extraClassName,
}: {
  comment: Comment;
  isActive: boolean;
  style: React.CSSProperties;
  bubbleId: string;
  isDismissing: boolean;
  onSetActive: () => void;
  onResolve: () => void;
  onReply: (body: string, visibility?: "internal" | "external") => Promise<void>;
  isExternal?: boolean;
  className?: string;
}) {
  const [hovered, setHovered] = useState(false);
  const firstThread = comment.threads[0];
  const replies = comment.threads.slice(1);
  const showActions = isActive || hovered;

  return (
    <div
      data-bubble-id={bubbleId}
      className={cn(
        "annotation-bubble absolute z-20 w-[280px] rounded-xl px-4 py-3 cursor-pointer",
        "backdrop-blur-md border border-[var(--border-subtle)]",
        comment.visibility === "external"
          ? isActive
            ? "bg-[oklch(0.99_0.012_70)] shadow-[0_1px_8px_oklch(0.70_0.06_70_/_0.10)]"
            : "bg-[oklch(0.98_0.01_70_/_0.92)]"
          : isActive
            ? "bg-[oklch(0.99_0.012_250)] shadow-[0_1px_8px_oklch(0.70_0.06_250_/_0.10)]"
            : "bg-[oklch(0.98_0.01_250_/_0.92)]",
        isDismissing && "bubble-dismiss",
        extraClassName,
      )}
      style={style}
      onClick={onSetActive}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Header: avatar + name/time + visibility badge + resolve */}
      <div className="flex items-start gap-2.5">
        <AuthorAvatar name={comment.authorDisplayName} />
        <div className="min-w-0 flex-1">
          <span className="text-[13px] font-semibold text-foreground truncate block">
            {comment.authorDisplayName}
          </span>
          <span className="text-[11px] text-[var(--text-quaternary)] tabular-nums">
            {formatTimestamp(comment.createdAt)}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <VisibilityBadge visibility={comment.visibility} />
          {showActions && !isDismissing && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onResolve();
              }}
              aria-label="Resolve comment"
              className="rounded-md p-1 text-muted-foreground hover:text-primary hover:bg-[var(--toolbar-btn-hover)] transition-colors"
            >
              <Check size={15} strokeWidth={2.5} />
            </button>
          )}
        </div>
      </div>
      {/* Body — flush left to use full bubble width */}
      {firstThread && (
        <div className="mt-2">
          <TruncatedText text={firstThread.body} />
        </div>
      )}
      {/* Replies always visible */}
      {!isDismissing && <ThreadReplies threads={replies} />}
      {/* Reply input only when active */}
      {isActive && !isDismissing && (
        <ReplyInput onSubmit={onReply} />
      )}
    </div>
  );
}

function RedlineBubble({
  redline,
  editor,
  isActive,
  style,
  bubbleId,
  isDismissing,
  onSetActive,
  onAccept,
  onReject,
  onReply,
  isExternal = false,
  triageInfo,
  className: extraClassName,
  groupMembers,
}: {
  redline: Redline;
  editor: Editor | null;
  isActive: boolean;
  style: React.CSSProperties;
  bubbleId: string;
  isDismissing: boolean;
  onSetActive: () => void;
  onAccept: () => void;
  onReject: () => void;
  onReply: (body: string, visibility?: "internal" | "external") => Promise<void>;
  isExternal?: boolean;
  triageInfo?: (TriageItem & { category: TriageCategory }) | undefined;
  className?: string;
  /** All members of the replace group (if this redline is part of a grouped set). */
  groupMembers?: Redline[];
}) {
  const [hovered, setHovered] = useState(false);
  const isReplace = !!groupMembers && groupMembers.length > 0;
  const isInsert = redline.changeType === "insert";
  const label = isReplace ? "Replace" : isInsert ? "Add" : "Delete";

  // ── Live text from the document ────────────────────────────────────
  // Read mark text directly from the ProseMirror doc so the bubble
  // updates immediately when the user edits inside a mark.

  /**
   * Read the live text for a specific mark from the document.
   * Falls back to the provided default if the mark is not found.
   */
  const readLiveText = (
    markName: "insertionMark" | "deletionMark",
    markId: string,
    fallback: string,
  ): string => {
    if (!editor || editor.isDestroyed) return fallback;
    const markType = editor.state.schema.marks[markName];
    if (!markType) return fallback;
    let liveText = "";
    editor.state.doc.descendants((node) => {
      if (!node.isText) return;
      const mark = node.marks.find(
        (m) => m.type === markType && m.attrs.redlineId === markId,
      );
      if (mark) liveText += node.text ?? "";
    });
    return liveText || fallback;
  };

  // For a replace group, aggregate live text for all delete/insert members.
  // The diff may produce multiple small delete/insert pairs (e.g., changing
  // two words in a sentence), so we concatenate them all.
  const allMembers = isReplace ? groupMembers! : [];
  const aggregatedDeleteText = isReplace
    ? allMembers
        .filter((m) => m.changeType === "delete")
        .map((m) => readLiveText("deletionMark", m.markId, m.originalText ?? m.proposedText))
        .join("")
    : null;
  const aggregatedInsertText = isReplace
    ? allMembers
        .filter((m) => m.changeType === "insert")
        .map((m) => readLiveText("insertionMark", m.markId, m.proposedText))
        .join("")
    : null;

  // For standalone insertions, read live text from the document so the
  // bubble updates when the user edits inside the mark.
  let text: string;
  if (isReplace) {
    text = ""; // Replace uses aggregatedDeleteText/aggregatedInsertText in JSX.
  } else if (isInsert) {
    text = readLiveText("insertionMark", redline.markId, redline.proposedText);
  } else {
    text = readLiveText("deletionMark", redline.markId, redline.originalText ?? redline.proposedText);
  }
  const showActions = isActive || hovered;

  return (
    <div
      data-bubble-id={bubbleId}
      className={cn(
        "annotation-bubble absolute z-20 w-[280px] rounded-xl px-4 py-3 cursor-pointer",
        "backdrop-blur-md border border-[var(--border-subtle)]",
        isActive
          ? "bg-white shadow-[0_1px_8px_oklch(0.50_0_0_/_0.06)]"
          : "bg-[oklch(0.99_0.002_0_/_0.92)]",
        isDismissing && "bubble-dismiss",
        extraClassName,
      )}
      style={style}
      onClick={onSetActive}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-start gap-2.5">
        <AuthorAvatar name={redline.authorDisplayName} />
        <div className="min-w-0 flex-1">
          <span className="text-[13px] font-semibold text-foreground truncate block">
            {redline.authorDisplayName}
          </span>
          <span className="text-[11px] text-[var(--text-quaternary)] tabular-nums">
            {formatTimestamp(redline.createdAt)}
          </span>
        </div>
        {showActions && !isDismissing && (
          <div className="flex items-center gap-0.5">
            <button
              onClick={(e) => {
                e.stopPropagation();
                onAccept();
              }}
              aria-label="Accept suggestion"
              className="rounded-md p-1 text-muted-foreground hover:bg-[oklch(0.93_0.06_145)] hover:text-[oklch(0.35_0.12_145)] transition-colors"
            >
              <Check size={15} strokeWidth={2.5} />
            </button>
            <button
              onClick={(e) => {
                e.stopPropagation();
                onReject();
              }}
              aria-label="Reject suggestion"
              className="rounded-md p-1 text-muted-foreground hover:bg-[oklch(0.93_0.06_25)] hover:text-[oklch(0.40_0.14_25)] transition-colors"
            >
              <X size={15} strokeWidth={2.5} />
            </button>
          </div>
        )}
      </div>
      {/* Body — flush left to use full bubble width */}
      <div className="mt-2">
        {triageInfo && (
          <div className="mb-1.5">
            <BubbleTriageBadge category={triageInfo.category} />
          </div>
        )}
        {isReplace ? (
          <div className="text-[13px] leading-relaxed">
            <span className="font-semibold text-[oklch(0.45_0.10_270)]">
              Replace:
            </span>
            <p className="mt-0.5">
              <span className="text-[oklch(0.40_0.14_25)] line-through">
                &ldquo;{aggregatedDeleteText}&rdquo;
              </span>
            </p>
            <p className="mt-0.5">
              <span className="text-[oklch(0.35_0.12_145)]">
                &ldquo;{aggregatedInsertText}&rdquo;
              </span>
            </p>
          </div>
        ) : (
          <p className="text-[13px] leading-relaxed">
            <span
              className={cn(
                "font-semibold",
                isInsert
                  ? "text-[oklch(0.35_0.12_145)]"
                  : "text-[oklch(0.40_0.14_25)]"
              )}
            >
              {label}:
            </span>{" "}
            <span className="text-muted-foreground">
              &ldquo;{text}&rdquo;
            </span>
          </p>
        )}
        {triageInfo && (
          <p className="mt-1 text-[11px] text-muted-foreground/80 leading-relaxed italic">
            {triageInfo.summary}
          </p>
        )}
      </div>
      {/* Replies always visible */}
      {!isDismissing && <ThreadReplies threads={redline.threads} />}
      {/* Reply input only when active */}
      {isActive && !isDismissing && (
        <ReplyInput onSubmit={onReply} />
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
        className="w-full max-w-xl animate-in slide-in-from-bottom-4 rounded-t-2xl bg-white/95 backdrop-blur-xl px-5 pb-6 pt-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drag handle */}
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-foreground/10" />

        {comment && (
          <div>
            <div className="flex items-start gap-2.5">
              <AuthorAvatar name={comment.authorDisplayName} />
              <div className="min-w-0 flex-1">
                <span className="text-[13px] font-semibold text-foreground">
                  {comment.authorDisplayName}
                </span>
                <span className="ml-2 text-[11px] text-[var(--text-quaternary)] tabular-nums">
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
                className="rounded-md p-1.5 text-muted-foreground hover:text-primary hover:bg-[var(--toolbar-btn-hover)] transition-colors"
              >
                <Check size={16} strokeWidth={2.5} />
              </button>
            </div>
            {comment.threads[0] && (
              <div className="mt-2">
                <TruncatedText text={comment.threads[0].body} />
              </div>
            )}
            <ThreadReplies threads={comment.threads.slice(1)} />
            <ReplyInput
              onSubmit={(body) => onReplyComment(comment.id, body)}
            />
          </div>
        )}

        {redline && (
          <div>
            <div className="flex items-start gap-2.5">
              <AuthorAvatar name={redline.authorDisplayName} />
              <div className="min-w-0 flex-1">
                <span className="text-[13px] font-semibold text-foreground">
                  {redline.authorDisplayName}
                </span>
                <span className="ml-2 text-[11px] text-[var(--text-quaternary)] tabular-nums">
                  {formatTimestamp(redline.createdAt)}
                </span>
              </div>
              <div className="flex items-center gap-0.5">
                <button
                  onClick={() => {
                    onAcceptRedline(redline.id);
                    onClose();
                  }}
                  aria-label="Accept suggestion"
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-[oklch(0.93_0.06_145)] hover:text-[oklch(0.35_0.12_145)] transition-colors"
                >
                  <Check size={16} strokeWidth={2.5} />
                </button>
                <button
                  onClick={() => {
                    onRejectRedline(redline.id);
                    onClose();
                  }}
                  aria-label="Reject suggestion"
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-[oklch(0.93_0.06_25)] hover:text-[oklch(0.40_0.14_25)] transition-colors"
                >
                  <X size={16} strokeWidth={2.5} />
                </button>
              </div>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed">
              <span
                className={cn(
                  "font-semibold",
                  redline.changeType === "insert"
                    ? "text-[oklch(0.35_0.12_145)]"
                    : "text-[oklch(0.40_0.14_25)]"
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
            <ThreadReplies threads={redline.threads} />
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
  isExternal = false,
  triageMap,
  focusedAnnotationIds = null,
}: InlineAnnotationBubblesProps) {
  const [renderPositions, setRenderPositions] = useState<
    Array<BubblePosition & { height?: number }>
  >([]);
  const [needsMeasure, setNeedsMeasure] = useState(false);
  const [dismissingIds, setDismissingIds] = useState<Set<string>>(new Set());
  const dismissingRef = useRef<Set<string>>(new Set());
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

  // ---- Click outside to deactivate ------------------------------------------
  useEffect(() => {
    if (!activeAnnotationId || !isWideScreen) return;

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      // If click is inside a bubble, do nothing (bubble handles its own click)
      if (target.closest(".annotation-bubble")) return;
      onSetActive(null, "comment");
    };

    document.addEventListener("mousedown", handleMouseDown);
    return () => document.removeEventListener("mousedown", handleMouseDown);
  }, [activeAnnotationId, isWideScreen, onSetActive]);

  // ---- Dismiss animation handler -------------------------------------------
  const dismissBubble = useCallback(
    (id: string, action: () => Promise<void>) => {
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

    // For grouped redlines (replace), emit a single bubble using the deletion's
    // position (the original text location). Track processed groupIds to avoid
    // duplicating the bubble for both the delete and insert halves.
    const processedGroups = new Set<string>();
    for (const r of redlines) {
      if (r.status !== "pending") continue;
      if (r.groupId && processedGroups.has(r.groupId)) continue;
      if (r.groupId) processedGroups.add(r.groupId);

      // For grouped redlines, prefer the deletion member's position (original text location).
      let representative = r;
      if (r.groupId) {
        const delMember = redlines.find(
          (s) => s.groupId === r.groupId && s.changeType === "delete" && s.status === "pending"
        );
        if (delMember) representative = delMember;
      }

      const markName =
        representative.changeType === "insert" ? "insertionMark" : "deletionMark";
      const pos = findMarkPosition(editor, markName, "redlineId", representative.markId);
      if (pos === null) continue;
      const coords = getCanvasRelativePosition(editor, pos);
      if (!coords) continue;
      // Use the representative's ID as the bubble ID.
      newPositions.push({ id: representative.id, type: "redline", ...coords });
    }

    for (const [id, savedPos] of dismissPositionsRef.current) {
      if (!newPositions.some((p) => p.id === id)) {
        newPositions.push(savedPos);
      }
    }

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
    update();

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

    // ResizeObserver catches layout changes from panel open/close —
    // the canvas width changes but no scroll or transaction fires.
    let resizeObserver: ResizeObserver | undefined;
    if (canvas) {
      resizeObserver = new ResizeObserver(update);
      resizeObserver.observe(canvas);
    }

    return () => {
      editor.off("transaction", update);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (canvas) canvas.removeEventListener("scroll", update);
      resizeObserver?.disconnect();
    };
  }, [editor, recalculate]);

  useEffect(() => {
    recalculate();
  }, [recalculate]);

  // ---- Align active bubble with its mark ------------------------------------

  const [activeTopOverride, setActiveTopOverride] = useState<number | null>(
    null
  );

  useEffect(() => {
    if (!activeAnnotationId || !editor || editor.isDestroyed) {
      setActiveTopOverride(null);
      return;
    }

    const comment = comments.find((c) => c.id === activeAnnotationId);
    const redline = redlines.find((r) => r.id === activeAnnotationId);

    let markTop: number | null = null;

    if (comment) {
      const pos = findMarkPosition(
        editor,
        "commentMark",
        "commentId",
        comment.anchorMarkId
      );
      if (pos !== null) {
        const coords = getCanvasRelativePosition(editor, pos);
        if (coords) markTop = coords.top;
      }
    } else if (redline) {
      const markName =
        redline.changeType === "insert" ? "insertionMark" : "deletionMark";
      const pos = findMarkPosition(editor, markName, "redlineId", redline.markId);
      if (pos !== null) {
        const coords = getCanvasRelativePosition(editor, pos);
        if (coords) markTop = coords.top;
      }
    }

    setActiveTopOverride(markTop);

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

  useEffect(() => {
    if (isWideScreen || !activeAnnotationId) return;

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

  // Determine which bubbles are "focused" vs "dimmed" in clause focus mode.
  const isBubbleFocused = (bp: BubblePosition): boolean => {
    if (!focusedAnnotationIds) return false; // no focus mode = no distinction
    if (bp.type === "comment") {
      const comment = comments.find((c) => c.id === bp.id);
      return comment ? focusedAnnotationIds.commentIds.has(comment.anchorMarkId) : false;
    }
    if (bp.type === "redline") {
      const redline = redlines.find((r) => r.id === bp.id);
      return redline ? focusedAnnotationIds.redlineMarkIds.has(redline.markId) : false;
    }
    return false;
  };

  const hasFocusMode = focusedAnnotationIds !== null;

  // ── Focus mode: compute fixed container position ──────────────────────
  // In focus mode, focused bubbles render inside a single fixed-position
  // scrollable container so they stay visible while the document scrolls.
  let focusContainerStyle: React.CSSProperties | null = null;
  if (hasFocusMode && editor && !editor.isDestroyed) {
    const canvas = editor.view.dom.closest(".editor-canvas") as HTMLElement | null;
    if (canvas) {
      const canvasRect = canvas.getBoundingClientRect();
      const firstFocused = renderPositions.find((bp) => isBubbleFocused(bp));
      if (firstFocused) {
        // Position the container starting at the page right edge + gap,
        // but pin the right edge to 12px from the viewport edge so bubbles
        // never clip off-screen.
        const idealLeft = canvasRect.left + firstFocused.left;
        focusContainerStyle = {
          position: "fixed",
          top: `${canvasRect.top + 20}px`,
          left: `${idealLeft}px`,
          right: "12px",
          bottom: "20px",
          zIndex: 30,
          overflowY: "auto",
        };
      }
    }
  }

  // Helper to render a single bubble (used in both normal and focus modes).
  const renderBubble = (
    bp: BubblePosition & { height?: number },
    style: React.CSSProperties,
    className: string,
  ) => {
    const isDismissing = dismissingIds.has(bp.id);
    const isThisActive = activeAnnotationId === bp.id;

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
          style={style}
          className={className}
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
          onReply={(body, visibility) =>
            onReplyComment(comment.id, body, visibility)
          }
          isExternal={isExternal}
        />
      );
    }

    if (bp.type === "redline") {
      const redline = redlines.find((r) => r.id === bp.id);
      if (!redline) return null;

      const groupMembers = redline.groupId
        ? redlines.filter(
            (r) => r.groupId === redline.groupId && r.status === "pending"
          )
        : undefined;

      const dismissGroupBubble = (action: () => Promise<void>) => {
        dismissBubble(bp.id, action);
        if (groupMembers) {
          for (const m of groupMembers) {
            if (m.id !== bp.id) dismissBubble(m.id, async () => {});
          }
        }
      };

      return (
        <RedlineBubble
          key={`redline-${bp.id}`}
          redline={redline}
          editor={editor}
          bubbleId={bp.id}
          isActive={isThisActive}
          isDismissing={isDismissing}
          style={style}
          className={className}
          onSetActive={() => handleBubbleClick(bp.id, "redline")}
          onAccept={() => {
            dismissGroupBubble(() => onAcceptRedline(bp.id));
          }}
          onReject={() => {
            dismissGroupBubble(() => onRejectRedline(bp.id));
          }}
          onReply={(body, visibility) =>
            onReplyRedline(redline.id, body, visibility)
          }
          isExternal={isExternal}
          triageInfo={triageMap?.get(redline.markId)}
          {...(groupMembers && groupMembers.length > 1 ? { groupMembers } : {})}
        />
      );
    }

    return null;
  };

  // Split bubbles into focused vs non-focused for separate rendering.
  const focusedBubbles = hasFocusMode
    ? renderPositions.filter((bp) => isBubbleFocused(bp))
    : [];
  const nonFocusedBubbles = hasFocusMode
    ? renderPositions.filter((bp) => !isBubbleFocused(bp))
    : renderPositions;

  return (
    <div ref={containerRef} className="contents">
      {/* ── Non-focused bubbles: normal absolute positioning ──────────── */}
      {nonFocusedBubbles.map((bp) => {
        const isThisActive = activeAnnotationId === bp.id;
        const top =
          isThisActive && activeTopOverride !== null
            ? activeTopOverride
            : bp.top;
        const dimStyle: React.CSSProperties = hasFocusMode
          ? { opacity: 0.12, filter: "blur(1px)", pointerEvents: "none", transition: "opacity 200ms ease-out, filter 200ms ease-out" }
          : {};
        return renderBubble(
          bp,
          { top: `${top}px`, left: `${bp.left}px`, ...dimStyle },
          "",
        );
      })}

      {/* ── Focused bubbles: fixed scrollable container ───────────────── */}
      {focusContainerStyle && focusedBubbles.length > 0 && (
        <div
          className="focus-bubble-container pr-3"
          style={focusContainerStyle}
        >
          <div className="flex flex-col gap-2.5">
            {focusedBubbles.map((bp) =>
              renderBubble(
                bp,
                {
                  position: "relative",
                  left: 0,
                  width: "100%",
                  transition: "box-shadow 200ms ease-out",
                },
                "!w-full ring-1 ring-[var(--border-default)] shadow-[0_2px_12px_rgba(120,100,80,0.10)]",
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── BubbleTriageBadge ──────────────────────────────────────────────────────

function BubbleTriageBadge({ category }: { category: TriageCategory }) {
  switch (category) {
    case "needsReview":
      return (
        <span className="inline-flex items-center gap-0.5 rounded-md bg-[oklch(0.96_0.04_25)] px-1.5 py-0.5 text-[10px] font-semibold text-[oklch(0.50_0.18_25)]">
          <AlertTriangle size={9} strokeWidth={2.5} />
          Needs review
        </span>
      );
    case "standard":
      return (
        <span className="inline-flex items-center gap-0.5 rounded-md bg-[oklch(0.96_0.04_145)] px-1.5 py-0.5 text-[10px] font-semibold text-[oklch(0.45_0.15_145)]">
          <CheckCircle2 size={9} strokeWidth={2.5} />
          Standard
        </span>
      );
    case "cosmetic":
      return (
        <span className="inline-flex items-center gap-0.5 rounded-md bg-[oklch(0.96_0.01_0)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-tertiary)]">
          <MinusCircle size={9} strokeWidth={2.5} />
          Cosmetic
        </span>
      );
  }
}
