"use client";

/**
 * CommentsPanel — the right-side comments panel in the editor.
 *
 * Displays all comments for the current contract, ordered by document
 * position (via creation time as a proxy). Each comment shows:
 *   - Author avatar + name + timestamp
 *   - Comment body (first thread entry)
 *   - Reply thread (expandable)
 *   - Reply composer
 *   - Resolve button
 *
 * The panel also includes a compose form for new comments, which appears
 * when the user triggers "add comment" from the floating context bar or
 * the toolbar.
 *
 * DESIGN.md compliance:
 *   - Three text color levels only (foreground / muted-foreground / foreground/30)
 *   - Inter (font-sans) for all UI text
 *   - No card-within-card — comments float on bg-background
 *   - border-border for dividers
 */

import { useState, useRef, useEffect } from "react";
import type { Comment } from "./hooks/useComments";
import { Check, Trash2, ChevronDown, ChevronUp, CornerDownRight } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Props ────────────────────────────────────────────────────────────────────

interface CommentsPanelProps {
  onClose: () => void;
  comments: Comment[];
  loading: boolean;
  activeCommentId: string | null;
  onResolve: (commentId: string, resolved: boolean) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
  onReply: (commentId: string, body: string) => Promise<void>;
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

  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function AuthorAvatar({ name }: { name: string }) {
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  return (
    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-semibold text-primary-foreground">
      {initials}
    </div>
  );
}

// ─── CommentCard ──────────────────────────────────────────────────────────────

function CommentCard({
  comment,
  isActive,
  onResolve,
  onDelete,
  onReply,
}: {
  comment: Comment;
  isActive: boolean;
  onResolve: (commentId: string, resolved: boolean) => Promise<void>;
  onDelete: (commentId: string) => Promise<void>;
  onReply: (commentId: string, body: string) => Promise<void>;
}) {
  const [showReplies, setShowReplies] = useState(false);
  const [replyText, setReplyText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);

  // Auto-scroll to this card when it becomes active.
  useEffect(() => {
    if (isActive && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [isActive]);

  const firstThread = comment.threads[0];
  const replies = comment.threads.slice(1);
  const isResolved = comment.resolvedAt !== null;

  const handleReply = async () => {
    if (!replyText.trim() || submitting) return;
    setSubmitting(true);
    await onReply(comment.id, replyText.trim());
    setReplyText("");
    setSubmitting(false);
  };

  // Resolved comments show as a collapsed single line.
  if (isResolved && !isActive) {
    return (
      <div
        ref={cardRef}
        className="flex items-center gap-2 px-4 py-2 opacity-50"
        data-comment-id={comment.id}
      >
        <Check size={14} className="text-primary shrink-0" />
        <span className="text-xs text-muted-foreground truncate">
          {comment.authorDisplayName}: {firstThread?.body ?? ""}
        </span>
        <button
          onClick={() => onResolve(comment.id, false)}
          className="ml-auto text-[11px] text-muted-foreground hover:text-foreground shrink-0"
        >
          Re-open
        </button>
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      data-comment-id={comment.id}
      className={cn(
        "border-b border-border px-4 py-3 transition-colors",
        isActive && "bg-white",
      )}
    >
      {/* Header: avatar + name + time + actions */}
      <div className="flex items-start gap-2">
        <AuthorAvatar name={comment.authorDisplayName} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-foreground truncate">
              {comment.authorDisplayName}
            </span>
            {comment.isImported && (
              <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                Imported
              </span>
            )}
            <span className="text-xs text-foreground/30 shrink-0">
              {formatTimestamp(comment.createdAt)}
            </span>
          </div>
          {/* Body */}
          <p className="mt-1 text-sm text-muted-foreground leading-relaxed">
            {firstThread?.body ?? ""}
          </p>
        </div>

        {/* Action buttons */}
        <div className="flex shrink-0 items-center gap-0.5 mt-0.5">
          <button
            onClick={() => onResolve(comment.id, true)}
            aria-label="Resolve comment"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-primary transition-colors"
          >
            <Check size={14} />
          </button>
          <button
            onClick={() => onDelete(comment.id)}
            aria-label="Delete comment"
            className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-destructive transition-colors"
          >
            <Trash2 size={14} />
          </button>
        </div>
      </div>

      {/* Replies toggle */}
      {replies.length > 0 && (
        <button
          onClick={() => setShowReplies((v) => !v)}
          className="mt-2 flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition-colors"
        >
          {showReplies ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          {replies.length} {replies.length === 1 ? "reply" : "replies"}
        </button>
      )}

      {/* Reply thread */}
      {showReplies &&
        replies.map((reply) => (
          <div key={reply.id} className="ml-4 mt-2 flex items-start gap-2">
            <CornerDownRight size={12} className="mt-1.5 text-border shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-foreground truncate">
                  {reply.authorDisplayName}
                </span>
                <span className="text-[11px] text-foreground/30">
                  {formatTimestamp(reply.createdAt)}
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {reply.body}
              </p>
            </div>
          </div>
        ))}

      {/* Reply composer */}
      <div className="mt-2 flex items-center gap-2">
        <input
          value={replyText}
          onChange={(e) => setReplyText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              handleReply();
            }
          }}
          placeholder="Reply..."
          className="flex-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-foreground/30 focus:outline-none focus:ring-1 focus:ring-ring"
        />
        {replyText.trim() && (
          <button
            onClick={handleReply}
            disabled={submitting}
            className="text-xs font-medium text-primary hover:text-primary/80 disabled:opacity-40"
          >
            Reply
          </button>
        )}
      </div>
    </div>
  );
}

// ─── CommentsPanel ────────────────────────────────────────────────────────────

export function CommentsPanel({
  onClose,
  comments,
  loading,
  activeCommentId,
  onResolve,
  onDelete,
  onReply,
}: CommentsPanelProps) {
  type Tab = "all" | "resolved";
  const [activeTab, setActiveTab] = useState<Tab>("all");

  const filtered =
    activeTab === "all"
      ? comments.filter((c) => c.resolvedAt === null)
      : comments.filter((c) => c.resolvedAt !== null);

  return (
    <aside className="w-80 shrink-0 border-l border-border bg-background flex flex-col">
      {/* Header */}
      <div className="flex h-10 items-center justify-between border-b border-border px-4">
        <h2 className="text-sm font-semibold text-foreground">Comments</h2>
        <button
          onClick={onClose}
          aria-label="Close comments panel"
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-border">
        <button
          onClick={() => setActiveTab("all")}
          className={cn(
            "flex-1 py-2 text-xs font-medium transition-colors",
            activeTab === "all"
              ? "border-b-2 border-primary text-primary"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Open ({comments.filter((c) => !c.resolvedAt).length})
        </button>
        <button
          onClick={() => setActiveTab("resolved")}
          className={cn(
            "flex-1 py-2 text-xs font-medium transition-colors",
            activeTab === "resolved"
              ? "border-b-2 border-primary text-primary"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          Resolved ({comments.filter((c) => c.resolvedAt).length})
        </button>
      </div>

      {/* Comment list */}
      <div className="flex-1 overflow-y-auto">
        {loading ? (
          <div className="flex flex-col gap-3 p-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="animate-pulse space-y-2">
                <div className="flex items-center gap-2">
                  <div className="h-7 w-7 rounded-full bg-muted" />
                  <div className="h-3 w-24 rounded bg-muted" />
                </div>
                <div className="ml-9 h-3 w-full rounded bg-muted/60" />
                <div className="ml-9 h-3 w-3/4 rounded bg-muted/60" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 p-6 text-center">
            <p className="text-sm text-muted-foreground">
              {activeTab === "all"
                ? "No open comments."
                : "No resolved comments."}
            </p>
            {activeTab === "all" && (
              <p className="text-xs text-foreground/30">
                Highlight text and click the comment icon to start a discussion.
              </p>
            )}
          </div>
        ) : (
          filtered.map((comment) => (
            <CommentCard
              key={comment.id}
              comment={comment}
              isActive={comment.id === activeCommentId}
              onResolve={onResolve}
              onDelete={onDelete}
              onReply={onReply}
            />
          ))
        )}
      </div>
    </aside>
  );
}
