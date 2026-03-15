"use client";

/**
 * AILoadingState — shared loading state components and constants extracted
 * from AIReviewPanel for reuse across the AI wizard flow.
 *
 * Used by:
 *   - AIReviewPanel (right-side panel loading state)
 *   - AIQuickSummaryCard (left-margin wizard card loading state)
 */

import { useState, useEffect } from "react";
import { Loader2, AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { QuickScanResult } from "@/lib/ai/schemas";

// ─── Loading status messages ────────────────────────────────────────────────────

export const LOADING_MESSAGES = [
  "Reading contract clauses...",
  "Checking for risks and one-sided terms...",
  "Identifying missing provisions...",
  "Analyzing obligation structures...",
  "Evaluating negotiability...",
  "Checking fintech regulatory compliance...",
  "Generating suggestions...",
  "Finalizing analysis...",
];

export const QUIRKY_MESSAGES = [
  "This might take a minute — go grab a coffee",
  "Or maybe crack open a cold one",
  "Perfect time to blend some sweet greens",
  "We're reading the fine print so you don't have to",
  "Maybe go pet your dog?",
  "Sneak in a quick stretch",
  "Or treat yourself to a snack",
  "We promise we're working hard back here",
];

// ─── Risk badge styles ──────────────────────────────────────────────────────────

export const RISK_STYLES: Record<string, { bg: string; text: string }> = {
  high: { bg: "bg-[var(--color-coral-light)] border-[var(--color-coral)]/20", text: "text-[oklch(0.45_0.18_25)]" },
  medium: { bg: "bg-[var(--color-gold-light)] border-[var(--color-gold)]/20", text: "text-[oklch(0.45_0.12_70)]" },
  low: { bg: "bg-[var(--color-sage-light)] border-[var(--color-sage)]/20", text: "text-[oklch(0.45_0.15_145)]" },
};

// ─── CompactLoadingState ─────────────────────────────────────────────────────

/**
 * Compact loading indicator with cycling status messages and an
 * indeterminate progress bar. Used in both the right-side AI Review
 * panel and the left-margin quick summary card.
 */
export function CompactLoadingState() {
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
    <div className="flex flex-col items-center gap-3 px-6 py-8 text-center border-b border-[var(--border-subtle)]">
      <div className="flex items-center gap-2.5">
        <Loader2 size={16} className="animate-spin text-primary" strokeWidth={2} />
        <p
          className="text-sm font-medium text-foreground min-h-[1.5em] transition-opacity duration-200"
          style={{ opacity: quirkyVisible ? 1 : 0 }}
        >
          {QUIRKY_MESSAGES[quirkyIndex]}
        </p>
      </div>
      <p
        className="text-[13px] text-muted-foreground leading-relaxed min-h-[1.5em] transition-opacity duration-200"
        style={{ opacity: statusVisible ? 1 : 0 }}
      >
        {LOADING_MESSAGES[messageIndex]}
      </p>
      <div className="w-48 h-1 rounded-full bg-[var(--border-subtle)] overflow-hidden">
        <div className="h-full bg-primary/60 rounded-full animate-progress-indeterminate" />
      </div>
    </div>
  );
}

// ─── QuickScanSection ──────────────────────────────────────────────────────────

/**
 * Renders the Haiku quick scan summary: contract type badge, risk level
 * badge, executive summary bullets, and red flags.
 *
 * Used in both the right-side AI Review panel and the left-margin
 * quick summary card.
 */
export function QuickScanSection({ quickScan }: { quickScan: QuickScanResult }) {
  const riskLevel = quickScan.overallRisk;
  const riskStyle = RISK_STYLES[riskLevel];

  return (
    <div className="border-b border-[var(--border-subtle)]">
      {/* Header */}
      <div className="px-6 pt-5 pb-1.5">
        <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[var(--text-quaternary)]">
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
