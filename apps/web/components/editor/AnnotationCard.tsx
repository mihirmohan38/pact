"use client";

/**
 * AnnotationCard — unified card for both comments and redlines.
 *
 * Renders in the AnnotationsPanel as a polished, Google Docs-inspired card
 * with hover-reveal actions, smooth reply expansion, and clear visual
 * hierarchy between comment types.
 *
 * DESIGN.md compliance:
 *   - Three text color levels only (foreground / muted-foreground / foreground/30)
 *   - Inter (font-sans) for all UI text
 *   - No card-within-card — cards float on panel background
 *   - border-border for dividers
 */

import { useState, useRef, useEffect } from "react";
import { Check, X, ChevronDown, ChevronUp, CornerDownRight, Trash2, MessageSquare, Undo2, Lock, Globe, AlertTriangle, CheckCircle2, MinusCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Comment } from "./hooks/useComments";
import type { Redline } from "./hooks/useRedlines";
import type { TriageCategory, TriageItem } from "./hooks/useAiAnalysis";

// ─── Shared types ────────────────────────────────────────────────────────────

export type AnnotationType = "comment" | "redline";

export interface AnnotationItem {
  type: AnnotationType;
  id: string;
  /** The mark ID used to locate this annotation in the document. */
  markId: string;
  authorDisplayName: string;
  createdAt: string;
  /** For comments: the first thread body. For redlines: the proposed/original text description. */
  body: string;
  /** Whether the annotation is resolved (comment resolved, redline accepted/rejected). */
  isResolved: boolean;
  /** Raw data for type-specific rendering. */
  comment?: Comment;
  redline?: Redline;
  /** For grouped replace: all members of the replace group. */
  groupMembers?: Redline[];
  /** AI triage info — only present for redlines after analysis is run. */
  triage?: (TriageItem & { category: TriageCategory }) | undefined;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function commentToAnnotation(c: Comment): AnnotationItem {
  const firstThread = c.threads[0];
  return {
    type: "comment",
    id: c.id,
    markId: c.anchorMarkId,
    authorDisplayName: c.authorDisplayName,
    createdAt: c.createdAt,
    body: firstThread?.body ?? "",
    isResolved: c.resolvedAt !== null,
    comment: c,
  };
}

export function redlineToAnnotation(r: Redline): AnnotationItem {
  const label = r.changeType === "insert" ? "Insert" : "Delete";
  const text = r.changeType === "insert" ? r.proposedText : r.originalText ?? r.proposedText;
  return {
    type: "redline",
    id: r.id,
    markId: r.markId,
    authorDisplayName: r.authorDisplayName,
    createdAt: r.createdAt,
    body: `${label}: "${text}"`,
    isResolved: r.status !== "pending",
    redline: r,
  };
}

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

/** Deterministic avatar color from name — avoids all-same-color avatars. */
const AVATAR_COLORS = [
  "bg-primary",                                    // forest green
  "bg-[oklch(0.55_0.15_250)]",                     // blue
  "bg-[oklch(0.50_0.16_295)]",                     // violet
  "bg-[oklch(0.55_0.15_30)]",                      // warm red
  "bg-[oklch(0.50_0.14_200)]",                     // teal
] as const;

function avatarColorFromName(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length]!;
}

function AuthorAvatar({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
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
        size === "md" && "h-8 w-8 text-[11px]",
        size === "sm" && "h-5 w-5 text-[8px]",
        colorClass,
      )}
    >
      {initials}
    </div>
  );
}

// ─── Thread reply ─────────────────────────────────────────────────────────────

interface ThreadReply {
  id: string;
  authorDisplayName: string;
  body: string;
  visibility?: "internal" | "external";
  createdAt: string;
}

// ─── Triage badge for AI Delta Review ─────────────────────────────────────────

export interface DeltaTriageBadge {
  severity: 'critical' | 'notable' | 'informational';
  summary: string;                    // One-line finding text
  analysisId: string;                 // For navigation
  findingIndex: number;               // Which finding to activate
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface AnnotationCardProps {
  item: AnnotationItem;
  isActive: boolean;
  /** When true, the card plays a dismiss animation (managed by parent panel). */
  isDismissing?: boolean;
  /**
   * When true, the visibility toggle is hidden — external users always post
   * external replies (the API enforces it server-side).
   */
  isExternal?: boolean;
  /** AI Delta Review triage badge — shown below content when present. */
  triageBadge?: DeltaTriageBadge | undefined;
  /** Show "COUNTERPARTY" eyebrow label above the author name. */
  isCounterparty?: boolean | undefined;
  /** Author name for counterparty display. */
  counterpartyAuthor?: string | undefined;
  /** Navigate to AI analysis finding when triage badge link is clicked. */
  onViewAnalysis?: ((analysisId: string, findingIndex: number) => void) | undefined;
  // Comment actions
  onResolveComment?: (commentId: string, resolved: boolean) => Promise<void>;
  onDeleteComment?: (commentId: string) => Promise<void>;
  onReplyComment?: (commentId: string, body: string, visibility?: "internal" | "external") => Promise<void>;
  // Redline actions
  onAcceptRedline?: (redlineId: string) => Promise<void>;
  onRejectRedline?: (redlineId: string) => Promise<void>;
  onWithdrawRedline?: (redlineId: string) => Promise<void>;
  onReplyRedline?: (redlineId: string, body: string, visibility?: "internal" | "external") => Promise<void>;
  /** Navigate the editor to this annotation's mark in the document. */
  onNavigate?: (item: AnnotationItem) => void;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AnnotationCard({
  item,
  isActive,
  isDismissing = false,
  isExternal = false,
  triageBadge,
  isCounterparty = false,
  counterpartyAuthor,
  onViewAnalysis,
  onResolveComment,
  onDeleteComment,
  onReplyComment,
  onAcceptRedline,
  onRejectRedline,
  onWithdrawRedline,
  onReplyRedline,
  onNavigate,
}: AnnotationCardProps) {
  const [showReplies, setShowReplies] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [replyVisibility, setReplyVisibility] = useState<"internal" | "external">(
    isExternal ? "external" : "internal"
  );
  const [submitting, setSubmitting] = useState(false);
  const [isComposerFocused, setIsComposerFocused] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isActive && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [isActive]);

  // Get thread replies based on type.
  const replies: ThreadReply[] =
    item.type === "comment"
      ? (item.comment?.threads.slice(1) ?? [])
      : (item.redline?.threads ?? []);

  const handleReply = async () => {
    if (!replyText.trim() || submitting) return;
    setSubmitting(true);
    const vis = isExternal ? "external" : replyVisibility;
    if (item.type === "comment" && onReplyComment) {
      await onReplyComment(item.id, replyText.trim(), vis);
    } else if (item.type === "redline" && onReplyRedline) {
      await onReplyRedline(item.id, replyText.trim(), vis);
    }
    setReplyText("");
    setReplyVisibility(isExternal ? "external" : "internal");
    setSubmitting(false);
  };

  // Resolved state — collapsed single line (only for comments).
  if (item.isResolved && item.type === "comment" && !isActive) {
    return (
      <div
        ref={cardRef}
        className="group flex items-center gap-3 px-6 py-3 transition-all duration-200 rounded-lg mx-1 hover:bg-[var(--background)]"
        data-annotation-id={item.id}
        data-annotation-type={item.type}
      >
        <div className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-sage-light)]">
          <Check size={10} className="text-primary" strokeWidth={3} />
        </div>
        <span className="text-xs text-[var(--text-secondary)] truncate leading-relaxed">
          <span className="font-medium text-[var(--text-tertiary)]">{item.authorDisplayName}</span>
          {" "}
          {item.body}
        </span>
        {onResolveComment && (
          <button
            onClick={() => onResolveComment(item.id, false)}
            className="ml-auto text-[11px] font-medium text-[var(--text-secondary)] opacity-0 group-hover:opacity-100 hover:text-foreground shrink-0 transition-all duration-150"
          >
            Re-open
          </button>
        )}
      </div>
    );
  }

  const isRedline = item.type === "redline";
  const redline = item.redline;
  const availableActions = redline?.availableActions ?? [];
  const canAccept = availableActions.includes("accept");
  const canReject = availableActions.includes("reject");
  const canWithdraw = availableActions.includes("withdraw");
  // Show redline action buttons if this user has any available action.
  const hasRedlineActions = canAccept || canReject || canWithdraw;

  return (
    <div
      ref={cardRef}
      data-annotation-id={item.id}
      data-annotation-type={item.type}
      onClick={() => onNavigate?.(item)}
      className={cn(
        "group relative px-6 py-5 transition-all duration-200 rounded-lg mx-1",
        onNavigate && "cursor-pointer",
        // Active card gets a white lift + left accent
        isActive
          ? "bg-white shadow-[0_1px_4px_rgba(120,100,80,0.08)] annotation-card-active"
          : "hover:bg-[var(--background)]",
        isDismissing && "annotation-card-dismiss",
      )}
    >
      {/* Left accent bar for active card */}
      <div
        className={cn(
          "absolute left-0 top-4 bottom-4 w-[3px] rounded-r-full transition-all duration-200",
          isActive
            ? isRedline
              ? redline?.changeType === "insert"
                ? "bg-[oklch(0.55_0.18_145)]"
                : "bg-[oklch(0.55_0.18_25)]"
              : item.comment?.visibility === "external"
                ? "bg-[oklch(0.55_0.15_70)]"
                : "bg-[oklch(0.55_0.15_250)]"
            : "bg-transparent",
        )}
      />

      {/* Header row: avatar + name + time */}
      <div className="flex items-start gap-3">
        <AuthorAvatar name={item.authorDisplayName} />
        <div className="min-w-0 flex-1">
          {/* Counterparty eyebrow — subtle attribution above author name */}
          {isCounterparty && (
            <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--text-tertiary)] leading-none block mb-0.5">
              Counterparty
            </span>
          )}
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold text-foreground truncate">
              {(isCounterparty && counterpartyAuthor) ? counterpartyAuthor : item.authorDisplayName}
            </span>
            <span className="text-[11px] text-[var(--text-quaternary)] shrink-0 tabular-nums">
              {formatTimestamp(item.createdAt)}
            </span>
          </div>
          {/* Visibility badge — comments only, below name to save space */}
          {!isRedline && item.comment && (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 mt-0.5 text-[10px] font-medium",
                item.comment.visibility === "external"
                  ? "text-[oklch(0.45_0.15_70)]"
                  : "text-[oklch(0.45_0.15_250)]",
              )}
            >
              {item.comment.visibility === "internal" ? (
                <Lock size={8} strokeWidth={2.5} />
              ) : (
                <Globe size={8} strokeWidth={2.5} />
              )}
              {item.comment.visibility === "external" ? "Shared" : "Internal"}
            </span>
          )}
        </div>

        {/* Action buttons — revealed on hover for comments, always visible when actions exist */}
        <div
          className={cn(
            "flex shrink-0 items-center gap-0.5 transition-opacity duration-150",
            // Show redline actions immediately when available; comment actions hover-reveal
            isRedline && hasRedlineActions
              ? "opacity-100"
              : "opacity-0 group-hover:opacity-100",
          )}
        >
          {isRedline ? (
            <>
              {canAccept && onAcceptRedline && (
                <button
                  onClick={(e) => { e.stopPropagation(); onAcceptRedline(item.id); }}
                  aria-label="Accept suggestion"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-tertiary)] hover:bg-[oklch(0.93_0.06_145)] hover:text-[oklch(0.35_0.12_145)] transition-colors duration-150"
                >
                  <Check size={14} strokeWidth={2.5} />
                </button>
              )}
              {canReject && onRejectRedline && (
                <button
                  onClick={(e) => { e.stopPropagation(); onRejectRedline(item.id); }}
                  aria-label="Reject suggestion"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-tertiary)] hover:bg-[oklch(0.93_0.06_25)] hover:text-[oklch(0.40_0.14_25)] transition-colors duration-150"
                >
                  <X size={14} strokeWidth={2.5} />
                </button>
              )}
              {canWithdraw && onWithdrawRedline && (
                <button
                  onClick={(e) => { e.stopPropagation(); onWithdrawRedline(item.id); }}
                  aria-label="Withdraw suggestion"
                  title="Withdraw your suggestion"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-tertiary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground transition-colors duration-150"
                >
                  <Undo2 size={13} strokeWidth={2.5} />
                </button>
              )}
            </>
          ) : (
            <>
              {onResolveComment && (
                <button
                  onClick={(e) => { e.stopPropagation(); onResolveComment(item.id, true); }}
                  aria-label="Resolve comment"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-tertiary)] hover:bg-[var(--toolbar-btn-active)] hover:text-primary transition-colors duration-150"
                >
                  <Check size={14} strokeWidth={2.5} />
                </button>
              )}
              {onDeleteComment && (
                <button
                  onClick={(e) => { e.stopPropagation(); onDeleteComment(item.id); }}
                  aria-label="Delete comment"
                  className="flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-tertiary)] hover:bg-[oklch(0.93_0.06_25)] hover:text-destructive transition-colors duration-150"
                >
                  <Trash2 size={13} strokeWidth={2.5} />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Body — full width below the header row */}
      {isRedline && redline ? (
        <div className="mt-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <div
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
                item.groupMembers
                  ? "bg-[oklch(0.93_0.06_270)] text-[oklch(0.45_0.10_270)]"
                  : redline.changeType === "insert"
                    ? "bg-[oklch(0.95_0.06_145)] text-[oklch(0.35_0.12_145)]"
                    : "bg-[oklch(0.95_0.06_25)] text-[oklch(0.40_0.14_25)]",
              )}
            >
              {item.groupMembers ? "Replace" : redline.changeType === "insert" ? "Insert" : "Delete"}
            </div>
            {/* AI triage badge — shows category after analysis */}
            {item.triage && <TriageBadge category={item.triage.category} />}
          </div>
          {item.groupMembers ? (
            <>
              <p className="mt-1.5 text-sm leading-relaxed">
                <span className="text-[oklch(0.40_0.14_25)] line-through">
                  &ldquo;{item.groupMembers.filter((m) => m.changeType === "delete").map((m) => m.originalText ?? m.proposedText).join("")}&rdquo;
                </span>
              </p>
              <p className="mt-0.5 text-sm leading-relaxed">
                <span className="text-[oklch(0.35_0.12_145)]">
                  &ldquo;{item.groupMembers.filter((m) => m.changeType === "insert").map((m) => m.proposedText).join("")}&rdquo;
                </span>
              </p>
            </>
          ) : (
            <p className="mt-1.5 text-sm text-[var(--text-secondary)] leading-relaxed">
              &ldquo;{redline.changeType === "delete" ? redline.originalText ?? redline.proposedText : redline.proposedText}&rdquo;
            </p>
          )}
          {/* AI triage summary — shown below the quoted text */}
          {item.triage && (
            <p className="mt-1 text-[11px] text-[var(--text-tertiary)] leading-relaxed italic">
              {item.triage.summary}
            </p>
          )}
          {/* Status label — shown when the redline is pending review */}
          {redline.statusLabel && (
            <p className="mt-1.5 text-[11px] font-medium text-[var(--text-tertiary)] italic">
              {redline.statusLabel}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-2 text-sm text-[var(--text-secondary)] leading-[1.6]">
          {item.body}
        </p>
      )}

      {/* AI Delta Review triage badge — inline within card, not a nested card */}
      {triageBadge && (
        <div className="border-t border-[var(--border-subtle)] mt-3 pt-3 animate-[triage-badge-enter_300ms_ease-out_both]">
          {/* Row 1: severity dot + one-line summary */}
          <div className="flex items-start gap-2">
            <span
              className={cn(
                "mt-[5px] h-2 w-2 shrink-0 rounded-full",
                triageBadge.severity === "critical" && "bg-[var(--color-coral)]",
                triageBadge.severity === "notable" && "bg-[var(--color-gold)]",
                triageBadge.severity === "informational" && "bg-[var(--color-sage)]",
              )}
              aria-hidden="true"
            />
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {triageBadge.summary}
            </p>
          </div>
          {/* Row 2: "View analysis" ghost link */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onViewAnalysis?.(triageBadge.analysisId, triageBadge.findingIndex);
            }}
            className="mt-1.5 ml-4 text-xs font-medium text-[var(--text-primary)] hover:underline transition-all duration-150 ease-out"
          >
            View analysis &rarr;
          </button>
        </div>
      )}

      {/* Replies toggle */}
      {replies.length > 0 && (
        <button
          onClick={(e) => { e.stopPropagation(); setShowReplies((v) => !v); }}
          className="mt-3 flex items-center gap-1.5 text-xs font-medium text-primary hover:text-primary/80 transition-colors duration-150"
        >
          {showReplies ? <ChevronUp size={12} strokeWidth={2.5} /> : <ChevronDown size={12} strokeWidth={2.5} />}
          {replies.length} {replies.length === 1 ? "reply" : "replies"}
        </button>
      )}

      {/* Reply thread — smooth expand */}
      <div
        className={cn(
          "overflow-hidden transition-all duration-200",
          showReplies ? "max-h-[1000px] opacity-100" : "max-h-0 opacity-0",
        )}
      >
        {replies.map((reply) => (
          <div key={reply.id} className="mt-4 flex items-start gap-2.5">
            <AuthorAvatar name={reply.authorDisplayName} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[13px] font-semibold text-foreground truncate">
                  {reply.authorDisplayName}
                </span>
                {/* Visibility dot — blue=internal, amber=shared */}
                {reply.visibility && (
                  <span
                    className={cn(
                      "inline-block h-1.5 w-1.5 shrink-0 rounded-full",
                      reply.visibility === "external"
                        ? "bg-[oklch(0.55_0.15_70)]"
                        : "bg-[oklch(0.55_0.15_250)]",
                    )}
                    title={reply.visibility === "external" ? "Shared" : "Internal"}
                  />
                )}
                <span className="text-[11px] text-[var(--text-quaternary)] tabular-nums">
                  {formatTimestamp(reply.createdAt)}
                </span>
              </div>
              <p className="mt-0.5 text-[13px] text-[var(--text-secondary)] leading-relaxed">
                {reply.body}
              </p>
            </div>
          </div>
        ))}
      </div>

      {/* Reply composer — expands on focus */}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions */}
      <div className="mt-3" onClick={(e) => e.stopPropagation()}>
        <div
          className={cn(
            "flex items-center gap-2 rounded-lg border transition-all duration-200",
            isComposerFocused
              ? "border-primary/50 bg-white ring-2 ring-primary/10"
              : "border-border bg-background",
          )}
        >
          <input
            value={replyText}
            onChange={(e) => setReplyText(e.target.value)}
            onFocus={() => setIsComposerFocused(true)}
            onBlur={() => {
              if (!replyText.trim()) setIsComposerFocused(false);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleReply();
              }
            }}
            placeholder="Reply..."
            className="flex-1 bg-transparent px-3 py-2 text-[13px] text-foreground placeholder:text-[var(--text-quaternary)] focus:outline-none"
          />
          <button
            onClick={handleReply}
            disabled={submitting || !replyText.trim()}
            className={cn(
              "mr-2 flex h-7 items-center rounded-md px-3 text-xs font-semibold transition-all duration-150",
              replyText.trim()
                ? "bg-primary text-primary-foreground hover:bg-[#15372a]"
                : "text-[var(--text-quaternary)] cursor-default",
            )}
          >
            Reply
          </button>
        </div>
        {/* Reply visibility toggle — hidden for external users */}
        {!isExternal && isComposerFocused && (
          <button
            type="button"
            onClick={() => setReplyVisibility((v) => (v === "internal" ? "external" : "internal"))}
            className={cn(
              "mt-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 transition-colors duration-150",
              replyVisibility === "internal"
                ? "bg-[oklch(0.95_0.04_250)] text-[oklch(0.45_0.15_250)]"
                : "bg-[oklch(0.95_0.04_70)] text-[oklch(0.45_0.15_70)]",
            )}
          >
            {replyVisibility === "internal" ? (
              <Lock size={9} strokeWidth={2.5} />
            ) : (
              <Globe size={9} strokeWidth={2.5} />
            )}
            <span className="text-[11px] font-medium">
              {replyVisibility === "internal" ? "Only your team" : "Shared with all parties"}
            </span>
          </button>
        )}
      </div>
    </div>
  );
}

// ─── TriageBadge ─────────────────────────────────────────────────────────────

export function TriageBadge({ category }: { category: TriageCategory }) {
  switch (category) {
    case "needsReview":
      return (
        <span className="inline-flex items-center gap-0.5 rounded-md bg-[oklch(0.96_0.04_25)] px-1.5 py-0.5 text-[10px] font-semibold text-[oklch(0.50_0.18_25)]">
          <AlertTriangle size={9} strokeWidth={2.5} />
          Review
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
