"use client";

/**
 * AIReviewSummaryBar — collapsible summary at top of the AI Review tab.
 *
 * v2: Contract type, risk level, and executive summary now come from the
 * quick scan (Haiku), not the deep review result. The deep review only
 * produces findings. This bar shows:
 *   - Contract type + overall risk level (from quick scan, color-coded)
 *   - Finding counts by severity (from deep review)
 *   - "Doc changed since last review" stale banner with re-analyze button
 *
 * DESIGN.md compliance:
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 *   - No card-within-card
 *   - border-border for dividers
 */

import { useState } from "react";
import { ChevronDown, ChevronUp, AlertTriangle, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import type { QuickScanResult } from "@/lib/ai/schemas";
import type { ReviewCounts, OverallRisk } from "./hooks/useAiAnalysis";

// ─── Risk color mapping ─────────────────────────────────────────────────────────

const RISK_STYLES: Record<OverallRisk, { text: string; bg: string; label: string }> = {
  high: {
    text: "text-[oklch(0.45_0.18_25)]",
    bg: "bg-[oklch(0.95_0.06_25)]",
    label: "High risk",
  },
  medium: {
    text: "text-[oklch(0.45_0.12_70)]",
    bg: "bg-[oklch(0.95_0.06_70)]",
    label: "Medium risk",
  },
  low: {
    text: "text-[oklch(0.45_0.15_145)]",
    bg: "bg-[oklch(0.95_0.04_145)]",
    label: "Low risk",
  },
};

// ─── Props ──────────────────────────────────────────────────────────────────────

interface AIReviewSummaryBarProps {
  /** Quick scan data for contract type + risk level */
  quickScan: QuickScanResult | null;
  counts: ReviewCounts;
  isStale?: boolean;
  analysisCreatedAt?: string | null | undefined;
  onReanalyze?: () => void;
}

/** Format an ISO date string as a relative time (e.g., "2h ago"). */
function formatRelativeTime(isoDate: string): string {
  const seconds = Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

// ─── Component ──────────────────────────────────────────────────────────────────

export function AIReviewSummaryBar({
  quickScan,
  counts,
  isStale = false,
  analysisCreatedAt,
  onReanalyze,
}: AIReviewSummaryBarProps) {
  const [expanded, setExpanded] = useState(true);
  const riskStyle = quickScan ? RISK_STYLES[quickScan.overallRisk] : null;

  return (
    <div className="border-b border-[var(--border-subtle)] px-6 py-4">
      {/* ── Stale banner ─────────────────────────────────────────────────── */}
      {isStale && (
        <div className="flex items-center gap-2.5 mb-4 rounded-lg bg-[oklch(0.96_0.04_70)] px-4 py-2.5">
          <AlertTriangle size={13} className="text-[oklch(0.50_0.14_70)] shrink-0" strokeWidth={2.5} />
          <span className="text-xs text-[oklch(0.45_0.12_70)] font-medium flex-1">
            Document changed since last review
            {analysisCreatedAt && (
              <span className="font-normal"> ({formatRelativeTime(analysisCreatedAt)})</span>
            )}
          </span>
          {onReanalyze && (
            <button
              onClick={onReanalyze}
              className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium text-primary hover:bg-[var(--background)] transition-colors duration-150"
            >
              <RefreshCw size={11} strokeWidth={2.5} />
              Re-analyze
            </button>
          )}
        </div>
      )}

      {/* ── Header: type + risk + counts + toggle ────────────────────────── */}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          {/* Contract type + risk badge (from quick scan) */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {quickScan ? (
              <>
                <span className="text-sm font-semibold text-foreground">
                  {quickScan.contractType}
                </span>
                {riskStyle && (
                  <span
                    className={cn(
                      "inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold",
                      riskStyle.bg,
                      riskStyle.text,
                    )}
                  >
                    {riskStyle.label}
                  </span>
                )}
              </>
            ) : (
              <span className="text-sm font-semibold text-foreground">
                Deep Analysis
              </span>
            )}
          </div>

          {/* Finding counts */}
          <p className="mt-1.5 text-xs text-muted-foreground tabular-nums">
            {counts.critical > 0 && (
              <span className="text-[oklch(0.45_0.18_25)] font-medium">
                {counts.critical} critical
              </span>
            )}
            {counts.critical > 0 && counts.notable > 0 && (
              <span className="text-[var(--text-quaternary)]"> · </span>
            )}
            {counts.notable > 0 && (
              <span className="text-[oklch(0.45_0.12_70)] font-medium">
                {counts.notable} notable
              </span>
            )}
            {(counts.critical > 0 || counts.notable > 0) && counts.informational > 0 && (
              <span className="text-[var(--text-quaternary)]"> · </span>
            )}
            {counts.informational > 0 && (
              <span className="text-[var(--text-quaternary)]">
                {counts.informational} ok
              </span>
            )}
          </p>
        </div>

        {/* Expand/collapse toggle */}
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-[var(--background)] hover:text-foreground transition-colors duration-150 shrink-0 mt-0.5"
          aria-label={expanded ? "Collapse summary" : "Expand summary"}
        >
          {expanded ? (
            <ChevronUp size={14} strokeWidth={2.5} />
          ) : (
            <ChevronDown size={14} strokeWidth={2.5} />
          )}
        </button>
      </div>

      {/* ── Finding details (expandable) ─────────────────────────────────── */}
      <div
        className={cn(
          "overflow-hidden transition-all duration-200",
          expanded ? "max-h-[1000px] opacity-100 mt-3" : "max-h-0 opacity-0",
        )}
      >
        <p className="text-[13px] text-muted-foreground leading-relaxed">
          {counts.total === 0
            ? "All clauses reviewed. No issues found."
            : `${counts.total} finding${counts.total === 1 ? "" : "s"} across the contract.`}
        </p>
      </div>
    </div>
  );
}
