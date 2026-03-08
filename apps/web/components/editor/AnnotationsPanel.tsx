"use client";

/**
 * AnnotationsPanel — unified right-side panel for comments + redlines.
 *
 * Google Docs-inspired design with Pact's warm identity. Features:
 *   - White panel that lifts off the editor canvas
 *   - Pill-style tab switcher
 *   - Compact filter chips
 *   - Skeleton loading states
 *   - Smooth entry animation
 *
 * DESIGN.md compliance:
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 *   - border-border for dividers
 */

import { useState, useMemo, useCallback, useRef } from "react";
import { Check, X, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Comment } from "./hooks/useComments";
import type { Redline } from "./hooks/useRedlines";
import {
  AnnotationCard,
  commentToAnnotation,
  redlineToAnnotation,
} from "./AnnotationCard";
import type { AnnotationItem } from "./AnnotationCard";

// ─── Props ────────────────────────────────────────────────────────────────────

interface AnnotationsPanelProps {
  onClose: () => void;
  /**
   * When true, visibility toggles are hidden — external users always post
   * external replies (the API enforces it server-side).
   */
  isExternal?: boolean;
  // Comment data + actions
  comments: Comment[];
  commentsLoading: boolean;
  activeCommentId: string | null;
  onResolveComment: (commentId: string, resolved: boolean) => Promise<void>;
  onDeleteComment: (commentId: string) => Promise<void>;
  onReplyComment: (commentId: string, body: string, visibility?: "internal" | "external") => Promise<void>;
  // Redline data + actions
  redlines: Redline[];
  redlinesLoading: boolean;
  activeRedlineId: string | null;
  onAcceptRedline: (redlineId: string) => Promise<void>;
  onRejectRedline: (redlineId: string) => Promise<void>;
  onWithdrawRedline: (redlineId: string) => Promise<void>;
  onReplyRedline: (redlineId: string, body: string, visibility?: "internal" | "external") => Promise<void>;
  onBulkAccept: () => Promise<void>;
  onBulkReject: () => Promise<void>;
  /** Navigate the editor cursor to an annotation's mark in the document. */
  onNavigate?: (item: AnnotationItem) => void;
}

type Tab = "open" | "resolved";
type Filter = "all" | "comments" | "suggestions";

// ─── Component ────────────────────────────────────────────────────────────────

export function AnnotationsPanel({
  onClose,
  isExternal = false,
  comments,
  commentsLoading,
  activeCommentId,
  onResolveComment,
  onDeleteComment,
  onReplyComment,
  redlines,
  redlinesLoading,
  activeRedlineId,
  onAcceptRedline,
  onRejectRedline,
  onWithdrawRedline,
  onReplyRedline,
  onBulkAccept,
  onBulkReject,
  onNavigate,
}: AnnotationsPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("open");
  const [filter, setFilter] = useState<Filter>("all");
  // IDs currently playing dismiss animation — kept in the list until animation ends.
  const [dismissingIds, setDismissingIds] = useState<Set<string>>(new Set());
  // Snapshot items that are being dismissed (so they stay visible during animation
  // even after the parent data changes and they'd normally be filtered out).
  const dismissedItemsRef = useRef<Map<string, AnnotationItem>>(new Map());

  const loading = commentsLoading || redlinesLoading;

  // Wrap an action with a dismiss animation at the panel level.
  // Snapshots the item, marks it as dismissing, waits for animation, then calls action.
  const withPanelDismiss = useCallback(
    (id: string, type: "comment" | "redline", action: () => Promise<void>) => {
      // Snapshot the current item before the action changes the data.
      const item = allAnnotationsRef.current.find((a) => a.id === id && a.type === type);
      if (item) dismissedItemsRef.current.set(`${type}-${id}`, item);

      setDismissingIds((prev) => new Set(prev).add(id));
      // Fire action immediately (don't delay the API call).
      action().finally(() => {
        setTimeout(() => {
          dismissedItemsRef.current.delete(`${type}-${id}`);
          setDismissingIds((prev) => {
            const next = new Set(prev);
            next.delete(id);
            return next;
          });
        }, 300); // matches card-dismiss animation duration
      });
    },
    []
  );

  // Build unified annotation list.
  const allAnnotations: AnnotationItem[] = useMemo(() => {
    const commentItems = comments.map(commentToAnnotation);
    const redlineItems = redlines.map(redlineToAnnotation);
    return [...commentItems, ...redlineItems].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [comments, redlines]);

  // Keep a ref so withPanelDismiss can snapshot items without stale closures.
  const allAnnotationsRef = useRef(allAnnotations);
  allAnnotationsRef.current = allAnnotations;

  // Tab filter — include dismissed items so they stay visible during animation.
  const tabFiltered = allAnnotations.filter((a) =>
    dismissingIds.has(a.id) || (activeTab === "open" ? !a.isResolved : a.isResolved)
  );

  // Merge back dismissed items that are no longer in allAnnotations
  // (already removed by the data refetch).
  for (const [, item] of dismissedItemsRef.current) {
    if (!tabFiltered.some((a) => a.id === item.id && a.type === item.type)) {
      tabFiltered.push(item);
    }
  }
  tabFiltered.sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
  );

  // Type filter.
  const filtered = tabFiltered.filter((a) => {
    if (dismissingIds.has(a.id)) return true; // always show dismissing items
    if (filter === "comments") return a.type === "comment";
    if (filter === "suggestions") return a.type === "redline";
    return true;
  });

  // Counts for tabs.
  const openCount = allAnnotations.filter((a) => !a.isResolved).length;
  const resolvedCount = allAnnotations.filter((a) => a.isResolved).length;
  const pendingRedlines = redlines.filter((r) => r.status === "pending").length;

  return (
    <aside className="annotations-panel w-[340px] shrink-0 bg-[oklch(0.98_0.003_85_/_0.85)] backdrop-blur-xl flex flex-col h-full min-h-0 border-l border-black/[0.06]">
      {/* ── Header ──────────────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-5 pt-4 pb-3">
        <h2 className="text-[13px] font-semibold text-foreground tracking-tight">
          Annotations
        </h2>
        <button
          onClick={onClose}
          aria-label="Close annotations panel"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-white/60 hover:text-foreground transition-colors duration-150"
        >
          <X size={14} strokeWidth={2.5} />
        </button>
      </div>

      {/* ── Tab switcher (frosted glass pills) ───────────────────────────── */}
      <div className="mx-5 mb-3 flex rounded-xl bg-black/[0.04] backdrop-blur-sm p-[3px]">
        {(["open", "resolved"] as const).map((tab) => {
          const count = tab === "open" ? openCount : resolvedCount;
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={cn(
                "flex-1 rounded-[9px] py-1.5 text-xs font-medium transition-all duration-200",
                isActive
                  ? "bg-white/80 backdrop-blur-sm text-foreground shadow-[0_1px_3px_rgba(0,0,0,0.04)]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab === "open" ? "Open" : "Resolved"}
              <span
                className={cn(
                  "ml-1 tabular-nums",
                  isActive ? "text-muted-foreground" : "text-foreground/30",
                )}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* ── Filter chips + bulk actions ──────────────────────────────────── */}
      <div className="flex items-center gap-1.5 border-b border-black/[0.06] px-5 pb-3">
        {(["all", "comments", "suggestions"] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={cn(
              "rounded-lg px-2.5 py-1 text-[11px] font-medium transition-all duration-150",
              filter === f
                ? "bg-white/70 backdrop-blur-sm text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04)] border border-black/[0.06]"
                : "text-muted-foreground hover:text-foreground hover:bg-white/40",
            )}
          >
            {f === "all" ? "All" : f === "comments" ? "Comments" : "Suggestions"}
          </button>
        ))}

        {/* Bulk actions (only when viewing open suggestions) */}
        {activeTab === "open" && pendingRedlines > 0 && (filter === "all" || filter === "suggestions") && (
          <div className="ml-auto flex items-center gap-0.5">
            <button
              onClick={onBulkAccept}
              aria-label="Accept all suggestions"
              className="flex h-6 w-6 items-center justify-center rounded-lg text-muted-foreground hover:bg-[oklch(0.93_0.06_145)] hover:text-[oklch(0.35_0.12_145)] transition-colors duration-150"
              title="Accept all"
            >
              <Check size={12} strokeWidth={2.5} />
            </button>
            <button
              onClick={onBulkReject}
              aria-label="Reject all suggestions"
              className="flex h-6 w-6 items-center justify-center rounded-lg text-muted-foreground hover:bg-[oklch(0.93_0.06_25)] hover:text-[oklch(0.40_0.14_25)] transition-colors duration-150"
              title="Reject all"
            >
              <X size={12} strokeWidth={2.5} />
            </button>
          </div>
        )}
      </div>

      {/* ── Annotation list ─────────────────────────────────────────────── */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {loading ? (
          /* Skeleton loading — three frosted placeholder cards */
          <div className="flex flex-col gap-2.5 px-3 pt-3">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="rounded-xl bg-white/40 backdrop-blur-sm border border-black/[0.04] px-4 py-3.5 animate-pulse"
                style={{ animationDelay: `${(i - 1) * 120}ms` }}
              >
                <div className="flex items-center gap-2.5">
                  <div className="h-7 w-7 rounded-full bg-black/[0.06]" />
                  <div className="space-y-1.5 flex-1">
                    <div className="flex items-center gap-2">
                      <div className="h-3 w-20 rounded-md bg-black/[0.06]" />
                      <div className="h-2.5 w-10 rounded-md bg-black/[0.04]" />
                    </div>
                  </div>
                </div>
                <div className="mt-2.5 space-y-1.5">
                  <div className="h-3 w-full rounded-md bg-black/[0.04]" />
                  <div className="h-3 w-3/4 rounded-md bg-black/[0.03]" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          /* Empty state */
          <div className="flex flex-col items-center justify-center gap-3 px-8 py-16 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/50 backdrop-blur-sm border border-black/[0.06]">
              <MessageSquare size={18} className="text-muted-foreground" strokeWidth={1.5} />
            </div>
            <div>
              <p className="text-[13px] font-medium text-foreground">
                {activeTab === "open"
                  ? "No open annotations"
                  : "No resolved annotations"}
              </p>
              {activeTab === "open" && (
                <p className="mt-1.5 text-xs text-foreground/30 leading-relaxed max-w-[200px]">
                  Highlight text and click the comment icon to start a discussion.
                </p>
              )}
            </div>
          </div>
        ) : (
          /* Annotation cards — frosted glass with spacing */
          <div className="flex flex-col gap-2 px-3 py-3">
            {filtered.map((item) => (
              <AnnotationCard
                key={`${item.type}-${item.id}`}
                item={item}
                isActive={
                  (item.type === "comment" && item.id === activeCommentId) ||
                  (item.type === "redline" && item.id === activeRedlineId)
                }
                isDismissing={dismissingIds.has(item.id)}
                isExternal={isExternal}
                onResolveComment={(id, resolved) => {
                  withPanelDismiss(id, "comment", () => onResolveComment(id, resolved));
                  return Promise.resolve();
                }}
                onDeleteComment={(id) => {
                  withPanelDismiss(id, "comment", () => onDeleteComment(id));
                  return Promise.resolve();
                }}
                onReplyComment={onReplyComment}
                onAcceptRedline={(id) => {
                  withPanelDismiss(id, "redline", () => onAcceptRedline(id));
                  return Promise.resolve();
                }}
                onRejectRedline={(id) => {
                  withPanelDismiss(id, "redline", () => onRejectRedline(id));
                  return Promise.resolve();
                }}
                onWithdrawRedline={(id) => {
                  withPanelDismiss(id, "redline", () => onWithdrawRedline(id));
                  return Promise.resolve();
                }}
                onReplyRedline={onReplyRedline}
                {...(onNavigate !== undefined ? { onNavigate } : {})}
              />
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
