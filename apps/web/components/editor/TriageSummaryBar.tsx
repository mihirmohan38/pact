"use client";

/**
 * TriageSummaryBar — sticky bar below the toolbar showing AI triage status.
 *
 * Three states:
 *   1. Idle: "AI Review" button to trigger analysis
 *   2. Loading: pulsing skeleton with progress text
 *   3. Results: triage category counts with click-to-filter
 *
 * DESIGN.md compliance:
 *   - Inter (font-sans) for all text
 *   - Three text color levels only
 *   - No card-within-card — sits in the sticky chrome
 *   - border-border for bottom divider
 *   - Green accent only for the CTA button
 */

import { Sparkles, AlertTriangle, CheckCircle2, MinusCircle, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AiAnalysisStatus } from "./hooks/useAiAnalysis";

// ─── Types ──────────────────────────────────────────────────────────────────────

export type TriageFilter = "all" | "needsReview" | "standard" | "cosmetic";

interface TriageSummaryBarProps {
  status: AiAnalysisStatus;
  triageCounts: {
    needsReview: number;
    standard: number;
    cosmetic: number;
    total: number;
  };
  errorMessage: string | null;
  onAnalyze: () => void;
  onDismiss: () => void;
  activeFilter: TriageFilter;
  onFilterChange: (filter: TriageFilter) => void;
}

// ─── Component ──────────────────────────────────────────────────────────────────

export function TriageSummaryBar({
  status,
  triageCounts,
  errorMessage,
  onAnalyze,
  onDismiss,
  activeFilter,
  onFilterChange,
}: TriageSummaryBarProps) {
  // Idle — show the trigger button
  if (status === "idle") {
    return (
      <div className="flex items-center justify-between border-b border-border bg-white px-4 py-1.5">
        <button
          onClick={onAnalyze}
          className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
        >
          <Sparkles size={12} strokeWidth={2.5} />
          AI Review
        </button>
        <button
          onClick={onDismiss}
          aria-label="Dismiss AI bar"
          className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-quaternary)] transition-colors hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground"
        >
          <X size={12} strokeWidth={2.5} />
        </button>
      </div>
    );
  }

  // Loading
  if (status === "loading") {
    return (
      <div className="flex items-center gap-3 border-b border-border bg-white px-4 py-2">
        <Loader2 size={14} className="animate-spin text-primary" strokeWidth={2.5} />
        <span className="text-xs text-muted-foreground">
          Analyzing contract with AI...
        </span>
      </div>
    );
  }

  // Error
  if (status === "error") {
    return (
      <div className="flex items-center justify-between border-b border-border bg-white px-4 py-2">
        <div className="flex items-center gap-2">
          <AlertTriangle size={13} className="text-[var(--severity-critical)]" strokeWidth={2.5} />
          <span className="text-xs text-muted-foreground">
            {errorMessage ?? "Analysis failed"}
          </span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={onAnalyze}
            className="rounded-md px-2.5 py-1 text-[11px] font-medium text-primary transition-colors hover:bg-[var(--toolbar-btn-hover)]"
          >
            Retry
          </button>
          <button
            onClick={onDismiss}
            aria-label="Dismiss"
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-quaternary)] transition-colors hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground"
          >
            <X size={12} strokeWidth={2.5} />
          </button>
        </div>
      </div>
    );
  }

  // Success — show triage counts as filter chips
  return (
    <div className="flex items-center justify-between border-b border-border bg-white px-4 py-1.5">
      <div className="flex items-center gap-1">
        <Sparkles size={12} className="mr-1 text-primary" strokeWidth={2.5} />

        {/* All chip */}
        <FilterChip
          active={activeFilter === "all"}
          onClick={() => onFilterChange("all")}
          label={`All ${triageCounts.total}`}
        />

        {/* Needs Review chip */}
        {triageCounts.needsReview > 0 && (
          <FilterChip
            active={activeFilter === "needsReview"}
            onClick={() => onFilterChange("needsReview")}
            icon={<AlertTriangle size={10} strokeWidth={2.5} />}
            label={`${triageCounts.needsReview} Needs review`}
            colorClass="text-[oklch(0.50_0.18_25)]"
            activeBg="bg-[oklch(0.96_0.04_25)]"
          />
        )}

        {/* Standard chip */}
        {triageCounts.standard > 0 && (
          <FilterChip
            active={activeFilter === "standard"}
            onClick={() => onFilterChange("standard")}
            icon={<CheckCircle2 size={10} strokeWidth={2.5} />}
            label={`${triageCounts.standard} Standard`}
            colorClass="text-[oklch(0.45_0.15_145)]"
            activeBg="bg-[oklch(0.96_0.04_145)]"
          />
        )}

        {/* Cosmetic chip */}
        {triageCounts.cosmetic > 0 && (
          <FilterChip
            active={activeFilter === "cosmetic"}
            onClick={() => onFilterChange("cosmetic")}
            icon={<MinusCircle size={10} strokeWidth={2.5} />}
            label={`${triageCounts.cosmetic} Cosmetic`}
            colorClass="text-foreground/40"
            activeBg="bg-[var(--toolbar-btn-hover)]"
          />
        )}
      </div>

      <div className="flex items-center gap-1">
        <button
          onClick={onAnalyze}
          className="rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground"
          title="Re-run AI analysis"
        >
          Re-analyze
        </button>
        <button
          onClick={onDismiss}
          aria-label="Dismiss AI bar"
          className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-quaternary)] transition-colors hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground"
        >
          <X size={12} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}

// ─── FilterChip ──────────────────────────────────────────────────────────────────

function FilterChip({
  active,
  onClick,
  icon,
  label,
  colorClass,
  activeBg,
}: {
  active: boolean;
  onClick: () => void;
  icon?: React.ReactNode;
  label: string;
  colorClass?: string;
  activeBg?: string;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-all duration-150",
        active
          ? cn(activeBg ?? "bg-[var(--toolbar-btn-active)]", colorClass ?? "text-foreground")
          : cn("text-muted-foreground hover:bg-[var(--toolbar-btn-hover)]", colorClass && "hover:" + colorClass),
      )}
    >
      {icon}
      {label}
    </button>
  );
}
