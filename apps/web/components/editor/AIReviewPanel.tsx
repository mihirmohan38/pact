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
import { Sparkles, AlertTriangle, ChevronDown, CheckCircle2, FileSearch } from "lucide-react";
import { cn } from "@/lib/utils";
import type { QuickScanResult } from "@/lib/ai/schemas";
import {
  findingKey,
  type ContractReviewResult,
  type ReviewFinding,
  type AnchorMap,
  type AiAnalysisStatus,
  type ReviewCounts,
} from "./hooks/useAiAnalysis";
import { AIReviewSummaryBar } from "./AIReviewSummaryBar";
import { ReviewFindingCard } from "./ReviewFindingCard";
import { CompactLoadingState, QuickScanSection } from "./AILoadingState";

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
    return (
      <div className="flex flex-col">
        {/* Deep analysis CTA */}
        <div className="flex flex-col items-center justify-center gap-5 px-10 py-16 text-center">
          {!quickScan && (
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/60 border border-black/[0.06]">
              <FileSearch size={24} className="text-muted-foreground" strokeWidth={1.5} />
            </div>
          )}
          <div>
            <p className="text-sm font-medium text-foreground">
              {quickScan ? "Deep Analysis" : "AI Contract Review"}
            </p>
            <p className="mt-2 text-[13px] text-muted-foreground leading-relaxed max-w-[280px]">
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
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[oklch(0.97_0.03_25)] border border-black/[0.06]">
          <AlertTriangle size={24} className="text-[oklch(0.55_0.18_25)]" strokeWidth={1.5} />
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
            <CheckCircle2 size={28} className="text-[oklch(0.55_0.15_145)]" strokeWidth={1.5} />
            <p className="text-sm font-medium text-foreground">
              No issues found
            </p>
            <p className="text-[13px] text-muted-foreground leading-relaxed max-w-[260px]">
              All clauses reviewed and found acceptable.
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
              />
            )}
          </div>
        )}

        {/* Pre-signing alerts — separate feature (Phase 2).
           Will be re-added in Phase 3 as PreSigningAlertRow in the walkthrough. */}

        {/* ── Disclaimer footer ───────────────────────────────────────── */}
        <div className="px-6 py-5 border-t border-black/[0.06]">
          <p className="text-[11px] text-foreground/30 leading-relaxed">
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
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div>
      <button
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center justify-between px-6 pt-4 pb-1.5 text-left group/header"
      >
        <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-foreground/30">
          {label}
          <span className="ml-1.5 tabular-nums normal-case tracking-normal">
            ({keyedFindings.length})
          </span>
        </p>
        <ChevronDown
          size={13}
          strokeWidth={2.5}
          className={cn(
            "text-foreground/30 transition-transform duration-200",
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

