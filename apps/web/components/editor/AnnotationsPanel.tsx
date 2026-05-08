"use client";

/**
 * AnnotationsPanel — unified right-side panel for comments, redlines, and AI review.
 *
 * Google Docs-inspired design with Pact's warm identity. Features:
 *   - Two top-level tabs: Annotations | AI Review
 *   - Within Annotations: pill-style open/resolved sub-tabs + filter chips
 *   - Within AI Review: full AIReviewPanel with findings, summary, and actions
 *   - Badge on AI Review tab showing count of unresolved critical + notable findings
 *   - Compact filter chips
 *   - Skeleton loading states
 *   - Smooth entry animation
 *
 * DESIGN.md compliance:
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 *   - border-border for dividers
 */

import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { Check, X, Sparkles } from "lucide-react";
import { Mascot } from "@/components/ui/mascot";
import { cn } from "@/lib/utils";
import type { QuickScanResult } from "@/lib/ai/schemas";
import type { Comment } from "./hooks/useComments";
import type { Redline } from "./hooks/useRedlines";
import type {
  ContractReviewResult,
  ReviewFinding,
  AnchorMap,
  AiAnalysisStatus,
  ReviewCounts,
  AnalysisHistoryEntry,
} from "./hooks/useAiAnalysis";
import {
  AnnotationCard,
  commentToAnnotation,
  redlineToAnnotation,
} from "./AnnotationCard";
import type { AnnotationItem, DeltaTriageBadge } from "./AnnotationCard";
import { AIReviewPanel } from "./AIReviewPanel";
import { isCounterpartyAuthor } from "@/lib/ai/triage-badges";

// ─── Top-level panel tab ────────────────────────────────────────────────────────

type PanelTab = "annotations" | "ai-review";

// ─── Props ────────────────────────────────────────────────────────────────────

interface AnnotationsPanelProps {
  onClose: () => void;
  /**
   * When true, visibility toggles are hidden — external users always post
   * external replies (the API enforces it server-side).
   */
  isExternal?: boolean;
  /** Which tab to show when the panel opens. Defaults to "annotations". */
  initialTab?: PanelTab;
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

  // ── AI Review props ───────────────────────────────────────────────────────
  contractId: string;
  quickScan: QuickScanResult | null;
  reviewResult: ContractReviewResult | null;
  anchorMap: AnchorMap | null;
  reviewStatus: AiAnalysisStatus;
  reviewErrorMessage: string | null;
  dismissedFindings: Set<string>;
  appliedFindings: Set<string>;
  reviewCounts: ReviewCounts | null;
  onAnalyzeReview: () => void;
  partiesConfirmed?: boolean;
  onApplyFinding: (finding: ReviewFinding, key: string) => void;
  onAcceptRiskFinding: (key: string) => void;
  onReopenFinding: (key: string) => void;
  onGoToAnchor: (anchorId: string) => void;
  /** The anchor ID of the finding the editor cursor is currently inside (for bidirectional nav). */
  activeFindingAnchorId?: string | null | undefined;
  /** Whether AI results are stale (document changed since analysis). */
  isStale?: boolean;
  /** ISO timestamp of when the analysis was created. */
  analysisCreatedAt?: string | null | undefined;

  // ── Delta review wiring ──────────────────────────────────────────────────
  /** List of all past analyses for this contract, newest first. */
  analysisHistory?: AnalysisHistoryEntry[] | undefined;
  /** ID of the currently selected historical analysis (null = current/latest). */
  selectedAnalysisId?: string | null | undefined;
  /** True when viewing a historical analysis (not the latest). */
  isViewingHistory?: boolean | undefined;
  /** Contract's partyMap for counterparty detection on annotation cards. */
  partyMap?: Record<string, "internal" | "counterparty"> | null | undefined;
  /** Run a delta review (incremental analysis of changes since a baseline). */
  onRunDelta?: ((opts: { baselineDate?: Date; partyFilter?: "counterparty" | "internal" }) => void) | undefined;
  /** Run a full analysis (re-run). */
  onRunFull?: (() => void) | undefined;
  /** Select a historical analysis to view its results. */
  onSelectAnalysis?: ((analysisId: string) => void) | undefined;
  /** Triage badge map: markId → DeltaTriageBadge for annotation card linking. */
  triageBadgeMap?: Map<string, DeltaTriageBadge> | undefined;
}

type SubTab = "open" | "resolved";
type Filter = "all" | "comments" | "suggestions";

// ─── Component ────────────────────────────────────────────────────────────────

export function AnnotationsPanel({
  onClose,
  isExternal = false,
  initialTab = "annotations",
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
  // AI Review props
  contractId,
  quickScan,
  reviewResult,
  anchorMap,
  reviewStatus,
  reviewErrorMessage,
  dismissedFindings,
  appliedFindings,
  reviewCounts,
  onAnalyzeReview,
  partiesConfirmed,
  onApplyFinding,
  onAcceptRiskFinding,
  onReopenFinding,
  onGoToAnchor,
  activeFindingAnchorId,
  isStale = false,
  analysisCreatedAt,
  // Delta review wiring
  analysisHistory,
  selectedAnalysisId,
  isViewingHistory,
  partyMap,
  onRunDelta,
  onRunFull,
  onSelectAnalysis,
  triageBadgeMap,
}: AnnotationsPanelProps) {
  const [panelTab, setPanelTab] = useState<PanelTab>(initialTab);
  // Sync when parent explicitly changes the initial tab (e.g. AI button clicked
  // while panel is already open on a different tab).
  useEffect(() => { setPanelTab(initialTab); }, [initialTab]);
  const [activeSubTab, setActiveSubTab] = useState<SubTab>("open");
  const [filter, setFilter] = useState<Filter>("all");
  // IDs currently playing dismiss animation — kept in the list until animation ends.
  const [dismissingIds, setDismissingIds] = useState<Set<string>>(new Set());
  // Snapshot items that are being dismissed (so they stay visible during animation
  // even after the parent data changes and they'd normally be filtered out).
  const dismissedItemsRef = useRef<Map<string, AnnotationItem>>(new Map());

  const loading = commentsLoading || redlinesLoading;

  // Badge count for AI Review tab — unresolved critical + notable findings.
  const reviewBadgeCount = reviewCounts
    ? reviewCounts.critical + reviewCounts.notable
    : 0;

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
  // Grouped redlines (replace) are merged into a single annotation item
  // so they appear as one card, not two.
  const allAnnotations: AnnotationItem[] = useMemo(() => {
    const commentItems = comments.map(commentToAnnotation);

    const processedGroups = new Set<string>();
    const redlineItems: AnnotationItem[] = [];
    for (const r of redlines) {
      if (r.groupId && processedGroups.has(r.groupId)) continue;
      if (r.groupId) {
        processedGroups.add(r.groupId);
        const partner = redlines.find(
          (s) => s.groupId === r.groupId && s.id !== r.id
        );
        // Find ALL members of this group (there can be many delete+insert pairs
        // from a diff-based replace).
        const members = redlines.filter((s) => s.groupId === r.groupId);
        if (members.length > 1) {
          const dels = members.filter((m) => m.changeType === "delete");
          const inss = members.filter((m) => m.changeType === "insert");
          const delText = dels.map((d) => d.originalText ?? d.proposedText).join("");
          const insText = inss.map((i) => i.proposedText).join("");
          // Use the first deletion as the representative.
          const representative = dels[0] ?? members[0]!;
          redlineItems.push({
            type: "redline",
            id: representative.id,
            markId: representative.markId,
            authorDisplayName: representative.authorDisplayName,
            createdAt: representative.createdAt,
            body: `Replace: "${delText}" → "${insText}"`,
            isResolved: representative.status !== "pending",
            redline: representative,
            groupMembers: members,
          });
          continue;
        }
      }
      redlineItems.push(redlineToAnnotation(r));
    }

    return [...commentItems, ...redlineItems].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [comments, redlines]);

  // Keep a ref so withPanelDismiss can snapshot items without stale closures.
  const allAnnotationsRef = useRef(allAnnotations);
  allAnnotationsRef.current = allAnnotations;

  // Sub-tab filter — include dismissed items so they stay visible during animation.
  const tabFiltered = allAnnotations.filter((a) =>
    dismissingIds.has(a.id) || (activeSubTab === "open" ? !a.isResolved : a.isResolved)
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

  // Counts for sub-tabs.
  const openCount = allAnnotations.filter((a) => !a.isResolved).length;
  const resolvedCount = allAnnotations.filter((a) => a.isResolved).length;
  const pendingRedlines = redlines.filter((r) => r.status === "pending").length;

  return (
    <aside className="annotations-panel w-[510px] shrink-0 bg-[oklch(0.98_0.003_85_/_0.92)] backdrop-blur-xl flex flex-col h-full min-h-0 border-l border-[var(--border-default)]">
      {/* ── Header with close button ─────────────────────────────────────── */}
      <div className="flex items-center justify-between px-6 pt-5 pb-3">
        <h2 className="text-sm font-semibold text-foreground tracking-tight">
          {panelTab === "annotations" ? "Annotations" : "AI Review"}
        </h2>
        <button
          onClick={onClose}
          aria-label="Close panel"
          className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:bg-[var(--background)] hover:text-foreground transition-colors duration-150"
        >
          <X size={14} strokeWidth={2.5} />
        </button>
      </div>

      {/* ── Top-level tab switcher (Annotations | AI Review) ─────────────── */}
      <div className="mx-6 mb-4 flex rounded-xl bg-[var(--background)] p-1">
        <button
          onClick={() => setPanelTab("annotations")}
          className={cn(
            "flex-1 rounded-[9px] py-2 text-[13px] font-medium transition-all duration-200",
            panelTab === "annotations"
              ? "bg-white text-foreground shadow-[0_1px_3px_rgba(120,100,80,0.08)]"
              : "text-[var(--text-secondary)] hover:text-foreground",
          )}
        >
          Annotations
        </button>
        <button
          onClick={() => setPanelTab("ai-review")}
          className={cn(
            "flex-1 rounded-[9px] py-2 text-[13px] font-medium transition-all duration-200 relative",
            panelTab === "ai-review"
              ? "bg-white text-foreground shadow-[0_1px_3px_rgba(120,100,80,0.08)]"
              : "text-[var(--text-secondary)] hover:text-foreground",
          )}
        >
          <Sparkles size={12} className="inline-block mr-1.5 -mt-0.5" strokeWidth={2.5} />
          AI Review
          {/* Badge with unresolved critical + notable count */}
          {reviewBadgeCount > 0 && panelTab !== "ai-review" && (
            <span className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] rounded-full bg-[oklch(0.50_0.18_25)] text-[10px] font-bold text-white px-1.5 tabular-nums">
              {reviewBadgeCount}
            </span>
          )}
        </button>
      </div>

      {/* ── AI Review tab content ─────────────────────────────────────────── */}
      {panelTab === "ai-review" && (
        <div className="flex-1 min-h-0 overflow-y-auto">
          <AIReviewPanel
            contractId={contractId}
            quickScan={quickScan}
            reviewResult={reviewResult}
            anchorMap={anchorMap}
            status={reviewStatus}
            errorMessage={reviewErrorMessage}
            dismissedFindings={dismissedFindings}
            appliedFindings={appliedFindings}
            reviewCounts={reviewCounts}
            onAnalyze={onAnalyzeReview}
            partiesConfirmed={partiesConfirmed ?? false}
            onApplyFinding={onApplyFinding}
            onAcceptRiskFinding={onAcceptRiskFinding}
            onReopenFinding={onReopenFinding}
            onGoToAnchor={onGoToAnchor}
            isStale={isStale}
            analysisCreatedAt={analysisCreatedAt}
            activeFindingAnchorId={activeFindingAnchorId}
            analysisHistory={analysisHistory}
            selectedAnalysisId={selectedAnalysisId}
            isViewingHistory={isViewingHistory}
            partyMap={partyMap}
            onRunDelta={onRunDelta}
            onRunFull={onRunFull ?? onAnalyzeReview}
            onSelectAnalysis={onSelectAnalysis}
            lastAnalysisDate={analysisHistory?.[0]?.createdAt ? new Date(analysisHistory[0].createdAt) : null}
          />
        </div>
      )}

      {/* ── Annotations tab content ──────────────────────────────────────── */}
      {panelTab === "annotations" && (
        <>
          {/* ── Sub-tab switcher (Open | Resolved) ─────────────────────── */}
          <div className="mx-6 mb-3 flex rounded-xl bg-[var(--background)] p-1">
            {(["open", "resolved"] as const).map((tab) => {
              const count = tab === "open" ? openCount : resolvedCount;
              const isActive = activeSubTab === tab;
              return (
                <button
                  key={tab}
                  onClick={() => setActiveSubTab(tab)}
                  className={cn(
                    "flex-1 rounded-[9px] py-1.5 text-[13px] font-medium transition-all duration-200",
                    isActive
                      ? "bg-white text-foreground shadow-[0_1px_3px_rgba(120,100,80,0.08)]"
                      : "text-[var(--text-secondary)] hover:text-foreground",
                  )}
                >
                  {tab === "open" ? "Open" : "Resolved"}
                  <span
                    className={cn(
                      "ml-1.5 tabular-nums",
                      isActive ? "text-[var(--text-tertiary)]" : "text-[var(--text-quaternary)]",
                    )}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* ── Filter chips + bulk actions ──────────────────────────────── */}
          <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] px-6 pb-3">
            {(["all", "comments", "suggestions"] as const).map((f) => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-xs font-medium transition-all duration-150",
                  filter === f
                    ? "bg-white text-foreground shadow-[0_1px_2px_rgba(120,100,80,0.06)] border border-[var(--border-subtle)]"
                    : "text-[var(--text-secondary)] hover:text-foreground hover:bg-[var(--background)]",
                )}
              >
                {f === "all" ? "All" : f === "comments" ? "Comments" : "Suggestions"}
              </button>
            ))}

            {/* Bulk actions (only when viewing open suggestions) */}
            {activeSubTab === "open" && pendingRedlines > 0 && (filter === "all" || filter === "suggestions") && (
              <div className="ml-auto flex items-center gap-1">
                <button
                  onClick={onBulkAccept}
                  aria-label="Accept all suggestions"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:bg-[oklch(0.93_0.06_145)] hover:text-[oklch(0.35_0.12_145)] transition-colors duration-150"
                  title="Accept all"
                >
                  <Check size={13} strokeWidth={2.5} />
                </button>
                <button
                  onClick={onBulkReject}
                  aria-label="Reject all suggestions"
                  className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--text-tertiary)] hover:bg-[oklch(0.93_0.06_25)] hover:text-[oklch(0.40_0.14_25)] transition-colors duration-150"
                  title="Reject all"
                >
                  <X size={13} strokeWidth={2.5} />
                </button>
              </div>
            )}
          </div>

          {/* ── Annotation list ─────────────────────────────────────────── */}
          <div className="flex-1 min-h-0 overflow-y-auto">
            {loading ? (
              /* Skeleton loading — three placeholder cards */
              <div className="flex flex-col gap-3 px-4 pt-4">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="rounded-xl bg-white/50 border border-[var(--border-subtle)] px-5 py-4 animate-pulse"
                    style={{ animationDelay: `${(i - 1) * 120}ms` }}
                  >
                    <div className="flex items-center gap-3">
                      <div className="h-8 w-8 rounded-full bg-[var(--border-default)]" />
                      <div className="space-y-2 flex-1">
                        <div className="flex items-center gap-2.5">
                          <div className="h-3 w-24 rounded-md bg-[var(--border-default)]" />
                          <div className="h-2.5 w-12 rounded-md bg-[var(--border-subtle)]" />
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 space-y-2">
                      <div className="h-3 w-full rounded-md bg-[var(--border-subtle)]" />
                      <div className="h-3 w-4/5 rounded-md bg-[var(--border-subtle)]/60" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filtered.length === 0 ? (
              /* Empty state */
              <div className="flex flex-col items-center justify-center gap-4 px-10 py-20 text-center">
                <Mascot state="empty" size="sm" />
                <div>
                  <p className="text-sm font-medium text-foreground">
                    {activeSubTab === "open"
                      ? "No open annotations"
                      : "No resolved annotations"}
                  </p>
                  {activeSubTab === "open" && (
                    <p className="mt-2 text-xs text-[var(--text-secondary)] leading-relaxed max-w-[260px]">
                      Highlight text and click the comment icon to start a discussion.
                    </p>
                  )}
                </div>
              </div>
            ) : (
              /* Annotation cards */
              <div className="flex flex-col gap-2 px-4 py-3">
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
                    triageBadge={triageBadgeMap?.get(item.markId ?? "")}
                    isCounterparty={isCounterpartyAuthor(item.authorDisplayName, partyMap ?? null)}
                    counterpartyAuthor={item.authorDisplayName}
                    onViewAnalysis={(analysisId, _findingIndex) => {
                      // Switch to AI Review tab to show the linked finding.
                      setPanelTab("ai-review");
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
}
