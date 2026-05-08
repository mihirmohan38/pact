"use client";

/**
 * AIReviewPanel — tab content for the AI Review feature.
 *
 * Renders within the AnnotationsPanel when the "AI Review" tab is active.
 * Contains:
 *   - Quick scan summary at the top (contract type, risk, red flags)
 *   - AIReviewSummaryBar (finding counts, stale banner)
 *   - Finding cards grouped by severity (critical first, then notable, then informational)
 *   - Disclaimer footer
 *   - Loading state with progress indicator + rotating status messages
 *   - Error state with retry button
 *   - Empty/idle state when no analysis has been run
 *
 * v2 changes:
 *   - Acceptable clauses section removed (will be derived client-side in Phase 3)
 *   - Summary bar now uses quick scan data for contract type + risk
 *   - "delete" category supported in finding cards
 *
 * DESIGN.md compliance:
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 *   - No card-within-card
 *   - border-border for dividers
 */

import { useState, useMemo } from "react";
import { Sparkles, AlertTriangle, ChevronDown, RotateCcw } from "lucide-react";
import { Mascot } from "@/components/ui/mascot";
import { cn } from "@/lib/utils";
import type { QuickScanResult } from "@/lib/ai/schemas";
import {
  findingKey,
  type ContractReviewResult,
  type ReviewFinding,
  type AnchorMap,
  type AiAnalysisStatus,
  type ReviewCounts,
  type AnalysisHistoryEntry,
} from "./hooks/useAiAnalysis";
import { AIReviewSummaryBar } from "./AIReviewSummaryBar";
import { ReviewFindingCard } from "./ReviewFindingCard";
import { CompactLoadingState, QuickScanSection } from "./AILoadingState";
import { DeltaReviewTrigger } from "./ai/DeltaReviewTrigger";
import { AnalysisHistoryDropdown } from "./ai/AnalysisHistoryDropdown";

// ─── Props ──────────────────────────────────────────────────────────────────────

interface AIReviewPanelProps {
  contractId: string;
  /** Quick scan data from the Haiku scan (stored on contract row) */
  quickScan: QuickScanResult | null;
  reviewResult: ContractReviewResult | null;
  anchorMap: AnchorMap | null;
  status: AiAnalysisStatus;
  errorMessage: string | null;
  dismissedFindings: Set<string>;
  appliedFindings: Set<string>;
  reviewCounts: ReviewCounts | null;
  onAnalyze: () => void;
  /** Whether parties have been confirmed — affects CTA copy */
  partiesConfirmed?: boolean;
  onApplyFinding: (finding: ReviewFinding, key: string) => void;
  onAcceptRiskFinding: (key: string) => void;
  onReopenFinding: (key: string) => void;
  onGoToAnchor: (anchorId: string) => void;
  isStale?: boolean;
  /** ISO timestamp of when the analysis was created. */
  analysisCreatedAt?: string | null | undefined;
  /** Anchor ID of the finding the editor cursor is currently inside. */
  activeFindingAnchorId?: string | null | undefined;

  // ── Delta review props (wired from ContractEditor via AnnotationsPanel) ──
  /** List of all past analyses for this contract, newest first. */
  analysisHistory?: AnalysisHistoryEntry[] | undefined;
  /** ID of the currently selected historical analysis (null = current/latest). */
  selectedAnalysisId?: string | null | undefined;
  /** True when viewing a historical analysis (not the latest). */
  isViewingHistory?: boolean | undefined;
  /** Contract's partyMap for display in delta review context. */
  partyMap?: Record<string, "internal" | "counterparty"> | null | undefined;
  /** The review intent that produced the current results ('full' | 'delta'). */
  reviewIntent?: "full" | "delta" | null | undefined;
  /** Baseline date for the initial delta review (from first analysis). */
  initialBaselineDate?: Date | null | undefined;
  /** Date of the most recent analysis (for "last analyzed" display). */
  lastAnalysisDate?: Date | null | undefined;
  /** Summary of changes since the baseline (redlines, comments, words). */
  changeSummary?: { redlinesAdded: number; commentsAdded: number; wordsChanged: number } | null | undefined;
  /** Run a delta review with the given options. */
  onRunDelta?: ((opts: { baselineDate?: Date; partyFilter?: "counterparty" | "internal" }) => void) | undefined;
  /** Run a full analysis (separate from the existing onAnalyze for clarity). */
  onRunFull?: (() => void) | undefined;
  /** Select a historical analysis to view its results. */
  onSelectAnalysis?: ((analysisId: string) => void) | undefined;
}

// ─── Component ──────────────────────────────────────────────────────────────────

export function AIReviewPanel({
  contractId,
  quickScan,
  reviewResult,
  anchorMap,
  status,
  errorMessage,
  dismissedFindings,
  appliedFindings,
  reviewCounts,
  onAnalyze,
  partiesConfirmed = false,
  onApplyFinding,
  onAcceptRiskFinding,
  onReopenFinding,
  onGoToAnchor,
  isStale = false,
  analysisCreatedAt,
  activeFindingAnchorId,
  // Delta review props
  analysisHistory,
  selectedAnalysisId,
  isViewingHistory = false,
  partyMap,
  reviewIntent,
  initialBaselineDate,
  lastAnalysisDate,
  changeSummary,
  onRunDelta,
  onRunFull,
  onSelectAnalysis,
}: AIReviewPanelProps) {
  // Each finding paired with its unique key (derived from original array index).
  type KeyedFinding = { finding: ReviewFinding; key: string };

  // Group findings by severity. Dismissed/applied findings are included
  // (shown muted with a reopen button) so users can revisit resolved items.
  const groupedFindings = useMemo(() => {
    if (!reviewResult) return null;

    const critical: KeyedFinding[] = [];
    const notable: KeyedFinding[] = [];
    const informational: KeyedFinding[] = [];

    for (let i = 0; i < reviewResult.findings.length; i++) {
      const finding = reviewResult.findings[i]!;
      const key = findingKey(finding, i);
      const keyed = { finding, key };
      switch (finding.severity) {
        case "critical":
          critical.push(keyed);
          break;
        case "notable":
          notable.push(keyed);
          break;
        case "informational":
          informational.push(keyed);
          break;
      }
    }

    return { critical, notable, informational };
  }, [reviewResult]);

  // ── Idle state ────────────────────────────────────────────────────────────
  if (status === "idle") {
    const hasHistory = (analysisHistory?.length ?? 0) > 0;

    return (
      <div className="flex flex-col">
        <div className="flex flex-col items-center justify-center gap-5 px-6 py-12">
          {/* Mascot: hidden when quickScan exists OR when history exists */}
          {!quickScan && !hasHistory && (
            <Mascot state="default" size="sm" />
          )}

          {/* History dropdown when past analyses exist */}
          {hasHistory && analysisHistory && onSelectAnalysis && (
            <AnalysisHistoryDropdown
              history={analysisHistory}
              selectedId={selectedAnalysisId ?? null}
              onSelect={onSelectAnalysis}
            />
          )}

          {/* Delta-aware trigger replaces the old static button */}
          {onRunDelta && onRunFull ? (
            <DeltaReviewTrigger
              hasHistory={hasHistory}
              lastAnalysisDate={lastAnalysisDate ?? null}
              partyMap={partyMap ?? null}
              reviewIntent={reviewIntent ?? null}
              initialBaselineDate={initialBaselineDate ?? null}
              onRunDelta={onRunDelta}
              onRunFull={onRunFull}
            />
          ) : (
            /* Fallback: original button for backwards compatibility */
            <>
              <div>
                <p className="text-sm font-medium text-foreground text-center">
                  {quickScan ? "Deep Analysis" : "AI Contract Review"}
                </p>
                <p className="mt-2 text-[13px] text-muted-foreground leading-relaxed max-w-[280px] text-center">
                  {quickScan
                    ? "Run a detailed clause-by-clause review with specific suggestions."
                    : "Analyze this contract for risks, one-sided terms, and missing clauses."}
                </p>
              </div>
              <button
                onClick={onAnalyze}
                className="inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
              >
                <Sparkles size={14} strokeWidth={2.5} />
                {partiesConfirmed ? "Run AI Review" : "Confirm parties to start"}
              </button>
              {!partiesConfirmed && (
                <p className="text-xs text-muted-foreground">
                  We need to know whose side we&apos;re on first
                </p>
              )}
            </>
          )}
        </div>

        {/* Quick scan summary — below the CTA so it doesn't bury the action */}
        {quickScan && <QuickScanSection quickScan={quickScan} />}
      </div>
    );
  }

  // ── Loading state ─────────────────────────────────────────────────────────
  if (status === "loading") {
    return (
      <div className="flex flex-col">
        {/* Compact loading indicator where the CTA was */}
        <CompactLoadingState />

        {/* Quick scan summary stays visible so user can continue reviewing */}
        {quickScan && <QuickScanSection quickScan={quickScan} />}
      </div>
    );
  }

  // ── Error state ───────────────────────────────────────────────────────────
  if (status === "error") {
    return (
      <div className="flex flex-col items-center justify-center gap-5 px-10 py-20 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[oklch(0.97_0.03_25)] border border-[var(--border-subtle)]">
          <AlertTriangle size={24} className="text-[var(--severity-critical)]" strokeWidth={1.5} />
        </div>
        <div>
          <p className="text-sm font-medium text-foreground">
            Analysis failed
          </p>
          <p className="mt-2 text-[13px] text-muted-foreground leading-relaxed max-w-[280px]">
            {errorMessage ?? "An unexpected error occurred. Please try again."}
          </p>
        </div>
        <button
          onClick={onAnalyze}
          className="inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          Retry
        </button>
      </div>
    );
  }

  // ── Success state — no results (shouldn't happen, but defensive) ──────────
  if (!reviewResult || !groupedFindings || !reviewCounts) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 px-10 py-20 text-center">
        <p className="text-sm font-medium text-foreground">
          No review results available
        </p>
        <button
          onClick={onAnalyze}
          className="inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Sparkles size={14} strokeWidth={2.5} />
          Run AI Review
        </button>
      </div>
    );
  }

  // ── Success state — findings ──────────────────────────────────────────────
  const hasFindings =
    groupedFindings.critical.length > 0 ||
    groupedFindings.notable.length > 0 ||
    groupedFindings.informational.length > 0;

  return (
    <div className="flex flex-col">
      {/* ── Quick scan summary (persists above deep analysis) ────────── */}
      {quickScan && <QuickScanSection quickScan={quickScan} />}

      {/* ── History dropdown ──────────────────────────────────────────── */}
      {(analysisHistory?.length ?? 0) > 0 && analysisHistory && onSelectAnalysis && (
        <div className="px-6 pt-4">
          <AnalysisHistoryDropdown
            history={analysisHistory}
            selectedId={selectedAnalysisId ?? null}
            onSelect={onSelectAnalysis}
          />
        </div>
      )}

      {/* ── Historical view banner ───────────────────────────────────── */}
      {isViewingHistory && (
        <div
          className="mx-6 mt-3 flex items-center justify-between rounded-lg px-4 py-3"
          style={{
            backgroundColor: "var(--color-gold-light)",
            borderLeft: "4px solid var(--color-gold)",
          }}
        >
          <p className="text-sm" style={{ color: "#92680B" }}>
            Viewing review from{" "}
            {analysisCreatedAt
              ? new Date(analysisCreatedAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })
              : "an earlier date"}
            . Actions are read-only.
          </p>
          <button
            onClick={onRunFull ?? onAnalyze}
            className={cn(
              "ml-3 inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5",
              "text-xs font-medium transition-colors duration-150",
              "text-[#92680B] hover:bg-[var(--color-gold)]/10",
            )}
          >
            <RotateCcw size={12} />
            Run new review
          </button>
        </div>
      )}

      {/* ── Change summary (delta reviews only) ──────────────────────── */}
      {changeSummary && (
        <div
          className="mx-6 mt-3 rounded-lg px-4 py-3"
          style={{ backgroundColor: "var(--color-lavender-light)" }}
        >
          <p className="text-xs font-medium" style={{ color: "#7C78B8" }}>
            Changes since last review
          </p>
          <p className="mt-1 text-[13px]" style={{ color: "var(--text-secondary)" }}>
            <span className="font-mono">{changeSummary.redlinesAdded}</span>{" "}
            {changeSummary.redlinesAdded === 1 ? "redline" : "redlines"}
            <span style={{ color: "var(--text-tertiary)" }}> &middot; </span>
            <span className="font-mono">{changeSummary.commentsAdded}</span>{" "}
            {changeSummary.commentsAdded === 1 ? "comment" : "comments"}
            <span style={{ color: "var(--text-tertiary)" }}> &middot; </span>
            ~<span className="font-mono">{changeSummary.wordsChanged}</span> words changed
          </p>
        </div>
      )}

      {/* ── Summary bar ────────────────────────────────────────────────── */}
      <AIReviewSummaryBar
        quickScan={quickScan}
        counts={reviewCounts}
        isStale={isStale}
        analysisCreatedAt={analysisCreatedAt}
        onReanalyze={onAnalyze}
      />

      {/* ── Finding cards ──────────────────────────────────────────────── */}
      <div>
        {!hasFindings ? (
          <div className="flex flex-col items-center justify-center gap-4 px-10 py-16 text-center">
            <Mascot state="success" size="sm" />
            <p className="text-sm font-medium text-foreground">
              No issues found
            </p>
            <p className="text-[13px] text-muted-foreground leading-relaxed max-w-[260px]">
              All clauses reviewed. No issues found.
            </p>
          </div>
        ) : (
          <div className="flex flex-col">
            {/* Critical findings */}
            {groupedFindings.critical.length > 0 && (
              <FindingSeverityGroup
                label="Critical"
                keyedFindings={groupedFindings.critical}
                appliedFindings={appliedFindings}
                dismissedFindings={dismissedFindings}
                onApply={onApplyFinding}
                onAcceptRisk={onAcceptRiskFinding}
                onReopen={onReopenFinding}
                onGoTo={onGoToAnchor}
                activeFindingAnchorId={activeFindingAnchorId}
                isReadOnly={isViewingHistory}
              />
            )}

            {/* Notable findings */}
            {groupedFindings.notable.length > 0 && (
              <FindingSeverityGroup
                label="Notable"
                keyedFindings={groupedFindings.notable}
                appliedFindings={appliedFindings}
                dismissedFindings={dismissedFindings}
                onApply={onApplyFinding}
                onAcceptRisk={onAcceptRiskFinding}
                onReopen={onReopenFinding}
                onGoTo={onGoToAnchor}
                activeFindingAnchorId={activeFindingAnchorId}
                isReadOnly={isViewingHistory}
              />
            )}

            {/* Informational findings — collapsed by default */}
            {groupedFindings.informational.length > 0 && (
              <FindingSeverityGroup
                label="Informational"
                keyedFindings={groupedFindings.informational}
                appliedFindings={appliedFindings}
                dismissedFindings={dismissedFindings}
                onApply={onApplyFinding}
                onAcceptRisk={onAcceptRiskFinding}
                onReopen={onReopenFinding}
                onGoTo={onGoToAnchor}
                activeFindingAnchorId={activeFindingAnchorId}
                defaultExpanded={false}
                isReadOnly={isViewingHistory}
              />
            )}
          </div>
        )}

        {/* Pre-signing alerts — separate feature (Phase 2).
           Will be re-added in Phase 3 as PreSigningAlertRow in the walkthrough. */}

        {/* ── Disclaimer footer ───────────────────────────────────────── */}
        <div className="px-6 py-5 border-t border-[var(--border-subtle)]">
          <p className="text-[11px] text-[var(--text-quaternary)] leading-relaxed">
            AI analysis is informational only — not legal advice. Review with qualified counsel.
          </p>
        </div>
      </div>
    </div>
  );
}

// ─── FindingSeverityGroup ────────────────────────────────────────────────────────

function FindingSeverityGroup({
  label,
  keyedFindings,
  appliedFindings,
  dismissedFindings,
  onApply,
  onAcceptRisk,
  onReopen,
  onGoTo,
  activeFindingAnchorId,
  defaultExpanded = true,
  isReadOnly = false,
}: {
  label: string;
  keyedFindings: { finding: ReviewFinding; key: string }[];
  appliedFindings: Set<string>;
  dismissedFindings: Set<string>;
  onApply: (finding: ReviewFinding, key: string) => void;
  onAcceptRisk: (key: string) => void;
  onReopen: (key: string) => void;
  onGoTo: (anchorId: string) => void;
  activeFindingAnchorId?: string | null | undefined;
  defaultExpanded?: boolean;
  /** When true, action buttons on findings are disabled (historical view). */
  isReadOnly?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div>
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between px-6 pt-4 pb-1.5 text-left group/header"
      >
        <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
          {label}
          <span className="ml-1.5 tabular-nums normal-case tracking-normal">
            ({keyedFindings.length})
          </span>
        </p>
        <ChevronDown
          size={13}
          strokeWidth={2.5}
          className={cn(
            "text-[var(--text-quaternary)] transition-transform duration-200",
            expanded && "rotate-180",
          )}
        />
      </button>
      <div
        className={cn(
          "overflow-hidden transition-all duration-200",
          expanded ? "max-h-[5000px] opacity-100" : "max-h-0 opacity-0",
        )}
      >
        <div className="flex flex-col gap-1">
          {keyedFindings.map(({ finding, key }) => (
            <ReviewFindingCard
              key={key}
              finding={finding}
              findingKey={key}
              isApplied={appliedFindings.has(key)}
              isDismissed={dismissedFindings.has(key)}
              isActive={activeFindingAnchorId === finding.anchorId}
              isReadOnly={isReadOnly}
              onApply={onApply}
              onAcceptRisk={onAcceptRisk}
              onReopen={onReopen}
              onGoTo={onGoTo}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

