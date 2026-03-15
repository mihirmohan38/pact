"use client";

/**
 * AIReviewCompletionCard — transient left-margin card shown when AI review
 * analysis completes.
 *
 * Purpose: teach the user that findings live on the left-margin clause
 * indicators. Shows a summary of what was found and a directional cue
 * pointing toward the colored spine bars.
 *
 * Lifecycle:
 *   - Appears when `reviewStatus` transitions to "success" after a fresh
 *     analysis (not on cached load).
 *   - Dismissed automatically when the user clicks any clause indicator
 *     (they've learned the pattern).
 *   - Dismissed manually via the ✕ button.
 *
 * Positioning: uses `position: fixed`, vertically centered in the viewport,
 * aligned to the left margin area (same zone as AIAnalysisBubble).
 *
 * DESIGN.md compliance:
 *   - Glassmorphic card matches AIAnalysisBubble (warm tint + backdrop-blur)
 *   - Eyebrow: 11px/500/uppercase/tracking-[0.1em]/text-primary
 *   - Body: 14px/400/text-muted-foreground (single text level for body)
 *   - Padding: p-6 (24px, 8px grid)
 *   - Shadow: shadow-[0_1px_3px_rgba(120,100,80,0.08)] only
 *   - Max 2 font sizes (eyebrow + body small)
 */

import type React from "react";
import { X, ArrowRight } from "lucide-react";
import type { ReviewCounts } from "./hooks/useAiAnalysis";

interface AIReviewCompletionCardProps {
  /** Finding counts (critical, notable, informational) */
  counts: ReviewCounts;
  /** Dismiss the card */
  onDismiss: () => void;
  /** Left position in px (viewport-relative, matches bubble positioning) */
  left: number;
}

export function AIReviewCompletionCard({
  counts,
  onDismiss,
  left,
}: AIReviewCompletionCardProps) {
  const totalIssues = counts.critical + counts.notable + counts.informational;

  return (
    <div
      className="ai-analysis-bubble-enter fixed z-50 w-[320px] rounded-xl border border-[var(--border-default)] bg-[oklch(0.99_0.002_85_/_0.95)] p-6 shadow-[0_1px_3px_rgba(120,100,80,0.08)] backdrop-blur-xl"
      style={{
        left: `${left}px`,
        top: "50%",
        transform: "translateY(-50%)",
      }}
    >
      {/* Close button */}
      <button
        onClick={onDismiss}
        className="absolute right-4 top-4 text-muted-foreground transition-colors hover:text-foreground"
        aria-label="Dismiss"
      >
        <X size={14} strokeWidth={2.5} />
      </button>

      {/* Eyebrow */}
      <p className="mb-3 text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
        Review Complete
      </p>

      {/* Directional cue — primary message, shown first */}
      {totalIssues > 0 && (
        <>
          <div className="flex items-start gap-3 text-sm leading-relaxed text-muted-foreground">
            <span className="flex-1">
              See those colored lines to the left of the text? Each one&apos;s a finding. Click to explore.
            </span>
            <ArrowRight
              size={14}
              strokeWidth={2.5}
              className="mt-1 shrink-0 text-primary"
            />
          </div>
          <div className="my-4 border-b border-border" />
        </>
      )}

      {/* Finding summary — severity counts are color-coded to match the clause bars */}
      <p className="pr-4 text-sm leading-relaxed text-muted-foreground">
        {totalIssues === 0
          ? "All clauses reviewed. No issues found."
          : <>We found {formatColoredSummary(counts)} in your contract.</>}
      </p>
    </div>
  );
}

/** Severity colors — match the clause bar colors from globals.css */
const SEVERITY_COLORS = {
  critical: "var(--severity-critical)",
  notable: "var(--severity-notable)",
  informational: "var(--severity-informational)",
} as const;

/**
 * Render a color-coded summary like "3 critical, 7 notable and 1 informational issue(s)".
 * Each severity label is colored to match its clause bar indicator.
 */
function formatColoredSummary(counts: ReviewCounts): React.ReactNode {
  const parts: Array<{ count: number; label: string; color: string }> = [];
  if (counts.critical > 0) parts.push({ count: counts.critical, label: "critical", color: SEVERITY_COLORS.critical });
  if (counts.notable > 0) parts.push({ count: counts.notable, label: "notable", color: SEVERITY_COLORS.notable });
  if (counts.informational > 0) parts.push({ count: counts.informational, label: "informational", color: SEVERITY_COLORS.informational });

  if (parts.length === 0) return "no issues";

  const total = counts.critical + counts.notable + counts.informational;
  const suffix = ` issue${total > 1 ? "s" : ""}`;

  return (
    <>
      {parts.map((part, i) => (
        <span key={part.label}>
          {i > 0 && i < parts.length - 1 && ", "}
          {i > 0 && i === parts.length - 1 && " and "}
          <span className="font-medium" style={{ color: part.color }}>
            {part.count} {part.label}
          </span>
        </span>
      ))}
      {suffix}
    </>
  );
}
