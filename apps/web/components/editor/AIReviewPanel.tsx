"use client";

/**
 * AIReviewPanel — tab content for the AI Review feature.
 *
 * Renders within the AnnotationsPanel when the "AI Review" tab is active.
 * Contains:
 *   - AIReviewSummaryBar at the top (contract type, risk, counts, executive summary)
 *   - Finding cards grouped by severity (critical first, then notable, then informational)
 *   - Collapsed "Reviewed & Acceptable" section at the bottom
 *   - Disclaimer footer
 *   - Loading state with progress indicator + rotating status messages
 *   - Error state with retry button
 *   - Empty/idle state when no analysis has been run
 *
 * DESIGN.md compliance:
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 *   - No card-within-card
 *   - border-border for dividers
 */

import { useState, useMemo, useEffect } from "react";
import { Sparkles, Loader2, AlertTriangle, ChevronDown, ChevronUp, CheckCircle2, FileSearch, Shield } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import type { QuickScanResult } from "@/lib/ai/schemas";
import type {
  ContractReviewResult,
  ReviewFinding,
  AnchorMap,
  AiAnalysisStatus,
  ReviewCounts,
} from "./hooks/useAiAnalysis";
import { AIReviewSummaryBar } from "./AIReviewSummaryBar";
import { ReviewFindingCard } from "./ReviewFindingCard";

// ─── Loading status messages ────────────────────────────────────────────────────

const LOADING_MESSAGES = [
  "Reading contract clauses...",
  "Checking for risks and one-sided terms...",
  "Identifying missing provisions...",
  "Comparing against market standards...",
  "Evaluating negotiability...",
  "Generating suggestions...",
  "Finalizing analysis...",
];

const QUIRKY_MESSAGES = [
  "This might take a minute — go grab a coffee ☕",
  "Or maybe crack open a cold one 🍺",
  "Perfect time to blend some sweet greens 🥬",
  "We're reading the fine print so you don't have to",
  "Maybe go pet your dog? 🐕",
  "Sneak in a quick stretch 🧘",
  "Or treat yourself to a snack 🍪",
  "We promise we're working hard back here",
];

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
  onApplyFinding: (finding: ReviewFinding) => void;
  onDismissFinding: (anchorId: string) => void;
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
  onDismissFinding,
  onGoToAnchor,
  isStale = false,
  analysisCreatedAt,
  activeFindingAnchorId,
}: AIReviewPanelProps) {
  const [showAcceptable, setShowAcceptable] = useState(false);

  // Group findings by severity, excluding dismissed ones.
  const groupedFindings = useMemo(() => {
    if (!reviewResult) return null;

    const critical: ReviewFinding[] = [];
    const notable: ReviewFinding[] = [];
    const informational: ReviewFinding[] = [];

    for (const finding of reviewResult.findings) {
      if (dismissedFindings.has(finding.anchorId)) continue;
      switch (finding.severity) {
        case "critical":
          critical.push(finding);
          break;
        case "notable":
          notable.push(finding);
          break;
        case "informational":
          informational.push(finding);
          break;
      }
    }

    return { critical, notable, informational };
  }, [reviewResult, dismissedFindings]);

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
    return <LoadingState />;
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
        result={reviewResult}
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
                findings={groupedFindings.critical}
                appliedFindings={appliedFindings}
                onApply={onApplyFinding}
                onDismiss={onDismissFinding}
                onGoTo={onGoToAnchor}
                activeFindingAnchorId={activeFindingAnchorId}
              />
            )}

            {/* Notable findings */}
            {groupedFindings.notable.length > 0 && (
              <FindingSeverityGroup
                label="Notable"
                findings={groupedFindings.notable}
                appliedFindings={appliedFindings}
                onApply={onApplyFinding}
                onDismiss={onDismissFinding}
                onGoTo={onGoToAnchor}
                activeFindingAnchorId={activeFindingAnchorId}
              />
            )}

            {/* Informational findings — collapsed by default */}
            {groupedFindings.informational.length > 0 && (
              <FindingSeverityGroup
                label="Informational"
                findings={groupedFindings.informational}
                appliedFindings={appliedFindings}
                onApply={onApplyFinding}
                onDismiss={onDismissFinding}
                onGoTo={onGoToAnchor}
                activeFindingAnchorId={activeFindingAnchorId}
                defaultExpanded={false}
              />
            )}
          </div>
        )}

        {/* ── Reviewed & Acceptable (collapsed) ───────────────────────── */}
        {reviewResult.acceptable.length > 0 && (
          <div className="border-t border-black/[0.06]">
            <button
              onClick={() => setShowAcceptable(!showAcceptable)}
              className="flex w-full items-center justify-between px-6 py-3.5 text-left hover:bg-black/[0.025] transition-colors duration-150"
            >
              <span className="text-[13px] font-medium text-muted-foreground">
                <CheckCircle2
                  size={13}
                  className="inline-block mr-2 text-[oklch(0.55_0.15_145)]"
                  strokeWidth={2.5}
                />
                {reviewResult.acceptable.length} clauses reviewed &amp; acceptable
              </span>
              {showAcceptable ? (
                <ChevronUp size={13} className="text-muted-foreground" strokeWidth={2.5} />
              ) : (
                <ChevronDown size={13} className="text-muted-foreground" strokeWidth={2.5} />
              )}
            </button>

            <div
              className={cn(
                "overflow-hidden transition-all duration-200",
                showAcceptable ? "max-h-[2000px] opacity-100" : "max-h-0 opacity-0",
              )}
            >
              <div className="px-6 pb-4 space-y-2.5">
                {reviewResult.acceptable.map((item, i) => (
                  <div
                    key={`${item.anchorId}-${i}`}
                    className="flex items-start gap-2.5 py-1.5 cursor-pointer hover:bg-black/[0.025] rounded-lg px-3 -mx-3 transition-colors duration-150"
                    onClick={() => onGoToAnchor(item.anchorId)}
                  >
                    <CheckCircle2
                      size={12}
                      className="text-[oklch(0.55_0.15_145)] shrink-0 mt-0.5"
                      strokeWidth={2.5}
                    />
                    <div className="min-w-0">
                      <span className="text-[13px] font-medium text-foreground">
                        {item.clause}
                      </span>
                      <p className="text-xs text-foreground/30 leading-relaxed mt-0.5">
                        {item.summary}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Pre-signing alerts (shown at end — review after applying fixes) */}
        {reviewResult.preSigningAlerts.length > 0 && (
          <div className="px-6 py-4 border-t border-black/[0.06]">
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[oklch(0.50_0.18_25)] mb-2.5">
              Pre-signing alerts
            </p>
            <div className="space-y-2">
              {reviewResult.preSigningAlerts.map((alert, i) => (
                <div
                  key={`alert-${i}`}
                  className="flex items-start gap-2.5 text-[13px] text-muted-foreground leading-relaxed"
                >
                  <AlertTriangle size={12} className="text-[oklch(0.55_0.18_25)] shrink-0 mt-0.5" strokeWidth={2.5} />
                  <span>{alert.description}</span>
                </div>
              ))}
            </div>
          </div>
        )}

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
  findings,
  appliedFindings,
  onApply,
  onDismiss,
  onGoTo,
  activeFindingAnchorId,
  defaultExpanded = true,
}: {
  label: string;
  findings: ReviewFinding[];
  appliedFindings: Set<string>;
  onApply: (finding: ReviewFinding) => void;
  onDismiss: (anchorId: string) => void;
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
            ({findings.length})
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
          {findings.map((finding, i) => (
            <ReviewFindingCard
              key={`${finding.anchorId}-${i}`}
              finding={finding}
              isApplied={appliedFindings.has(finding.anchorId)}
              isActive={activeFindingAnchorId === finding.anchorId}
              onApply={onApply}
              onDismiss={onDismiss}
              onGoTo={onGoTo}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── LoadingState ────────────────────────────────────────────────────────────────

/**
 * Animated loading state with rotating status messages and a progress indicator.
 */
function LoadingState() {
  const [messageIndex, setMessageIndex] = useState(0);
  const [quirkyIndex, setQuirkyIndex] = useState(0);
  const [quirkyVisible, setQuirkyVisible] = useState(true);
  const [statusVisible, setStatusVisible] = useState(true);

  // Cycle technical status messages every 3s with fade
  useEffect(() => {
    const interval = setInterval(() => {
      setStatusVisible(false);
      setTimeout(() => {
        setMessageIndex((prev) => (prev + 1) % LOADING_MESSAGES.length);
        setStatusVisible(true);
      }, 200);
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // Cycle quirky messages every 4s (offset rhythm) with fade
  useEffect(() => {
    const interval = setInterval(() => {
      setQuirkyVisible(false);
      setTimeout(() => {
        setQuirkyIndex((prev) => (prev + 1) % QUIRKY_MESSAGES.length);
        setQuirkyVisible(true);
      }, 200);
    }, 4000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex flex-col items-center justify-center gap-5 px-10 py-20 text-center">
      <div className="relative flex h-14 w-14 items-center justify-center">
        <Loader2 size={28} className="animate-spin text-primary" strokeWidth={1.5} />
      </div>
      <div>
        <p
          className="text-sm font-medium text-foreground min-h-[1.5em] transition-opacity duration-200"
          style={{ opacity: quirkyVisible ? 1 : 0 }}
        >
          {QUIRKY_MESSAGES[quirkyIndex]}
        </p>
        <p
          className="mt-2.5 text-[13px] text-muted-foreground leading-relaxed min-h-[2em] transition-opacity duration-200"
          style={{ opacity: statusVisible ? 1 : 0 }}
        >
          {LOADING_MESSAGES[messageIndex]}
        </p>
      </div>

      {/* Progress bar */}
      <div className="w-56 h-1 rounded-full bg-black/[0.06] overflow-hidden">
        <div className="h-full bg-primary/60 rounded-full animate-progress-indeterminate" />
      </div>
    </div>
  );
}

// ─── QuickScanSection ──────────────────────────────────────────────────────────

const RISK_STYLES: Record<string, { bg: string; text: string }> = {
  high: { bg: "bg-red-50 border-red-200", text: "text-red-700" },
  medium: { bg: "bg-amber-50 border-amber-200", text: "text-amber-700" },
  low: { bg: "bg-emerald-50 border-emerald-200", text: "text-emerald-700" },
};

/**
 * Renders the Haiku quick scan summary at the top of the AI Review panel.
 * Shows contract type, risk level, executive summary bullets, and red flags.
 */
function QuickScanSection({ quickScan }: { quickScan: QuickScanResult }) {
  const riskLevel = quickScan.overallRisk;
  const riskStyle = RISK_STYLES[riskLevel];

  return (
    <div className="border-b border-black/[0.06]">
      {/* Header */}
      <div className="px-6 pt-5 pb-1.5">
        <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-foreground/30">
          Quick summary
        </p>
      </div>

      <div className="px-6 pb-5 space-y-4">
        {/* Badges */}
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="text-xs">
            {quickScan.contractType}
          </Badge>
          {riskStyle && (
            <span
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${riskStyle.bg} ${riskStyle.text}`}
            >
              {riskLevel} risk
            </span>
          )}
        </div>

        {/* Executive summary */}
        {quickScan.executiveSummary.length > 0 && (
          <ul className="space-y-1.5">
            {quickScan.executiveSummary.map((line, i) => (
              <li key={i} className="flex gap-2 text-[13px] text-muted-foreground">
                <span className="mt-1.5 block h-1 w-1 shrink-0 rounded-full bg-primary" />
                <span className="leading-relaxed">{line}</span>
              </li>
            ))}
          </ul>
        )}

        {/* Red flags */}
        {quickScan.topRedFlags.length > 0 && (
          <div className="space-y-1.5">
            {quickScan.topRedFlags.map((flag, i) => (
              <div key={i} className="flex gap-2 text-[13px] text-muted-foreground">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" strokeWidth={2} />
                <span className="leading-relaxed">{flag}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
