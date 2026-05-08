"use client";

/**
 * DeltaReviewTrigger — entry point for running delta or full AI reviews.
 *
 * Adapts its UI based on:
 *   - Whether prior analysis history exists
 *   - Whether a party map is configured
 *   - Whether the review intent is 'full' or 'delta'
 *
 * Personality: MINIMAL (editor context).
 * DESIGN.md: max two text tiers per section, Inter for all UI text,
 *   no mascot, no personality copy, spring easing on state transitions only.
 */

import { useState, useCallback, useMemo } from "react";
import { Sparkles, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

interface DeltaReviewTriggerProps {
  hasHistory: boolean;
  lastAnalysisDate: Date | null;
  partyMap: Record<string, "internal" | "counterparty"> | null;
  reviewIntent: "full" | "delta" | null;
  initialBaselineDate: Date | null;
  onRunDelta: (opts: {
    baselineDate?: Date;
    partyFilter?: "counterparty" | "internal";
  }) => void;
  onRunFull: () => void;
  isLoading?: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Format a Date to YYYY-MM-DD for the date input value. */
function toDateInputValue(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Extract counterparty names from partyMap. */
function getCounterpartyNames(
  partyMap: Record<string, "internal" | "counterparty">,
): string[] {
  return Object.entries(partyMap)
    .filter(([, role]) => role === "counterparty")
    .map(([name]) => name);
}

// ─── Component ────────────────────────────────────────────────────────────────

export function DeltaReviewTrigger({
  hasHistory,
  lastAnalysisDate,
  partyMap,
  reviewIntent,
  initialBaselineDate,
  onRunDelta,
  onRunFull,
  isLoading = false,
}: DeltaReviewTriggerProps) {
  // ── Local state ───────────────────────────────────────────────────────────

  const defaultDate = initialBaselineDate ?? lastAnalysisDate ?? null;
  const [baselineDate, setBaselineDate] = useState<string>(
    defaultDate ? toDateInputValue(defaultDate) : "",
  );
  const [partyFilter, setPartyFilter] = useState<"all" | "counterparty">(
    "counterparty",
  );

  // ── Derived ───────────────────────────────────────────────────────────────

  const counterpartyNames = useMemo(() => {
    if (!partyMap) return [];
    return getCounterpartyNames(partyMap);
  }, [partyMap]);

  const hasPartyMap = partyMap !== null && Object.keys(partyMap).length > 0;

  // Determine which state to render
  const showFullOnly =
    !hasHistory && (!hasPartyMap || reviewIntent === "full");
  const showDeltaFirstUpload =
    !hasHistory && reviewIntent === "delta" && hasPartyMap;
  const showDeltaWithHistory = hasHistory;

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleRunDelta = useCallback(() => {
    const opts: Parameters<typeof onRunDelta>[0] = {};
    if (baselineDate) {
      opts.baselineDate = new Date(baselineDate);
    }
    if (hasPartyMap && partyFilter === "counterparty") {
      opts.partyFilter = "counterparty";
    }
    onRunDelta(opts);
  }, [baselineDate, hasPartyMap, partyFilter, onRunDelta]);

  // ── Full-only state ───────────────────────────────────────────────────────

  if (showFullOnly) {
    return (
      <div className="flex flex-col gap-3">
        <button
          onClick={onRunFull}
          disabled={isLoading}
          className={cn(
            "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5",
            "bg-primary text-primary-foreground text-sm font-medium",
            "transition-all duration-150",
            "hover:bg-[var(--primary-hover)] active:scale-[0.98]",
            "disabled:opacity-50 disabled:pointer-events-none",
          )}
        >
          {isLoading ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Sparkles size={14} strokeWidth={2.5} />
          )}
          Review contract
        </button>

        {/* Party map nudge */}
        {!hasPartyMap && (
          <div
            className="rounded-lg px-4 py-2.5"
            style={{
              backgroundColor: "var(--color-gold-light)",
              borderLeft: "4px solid var(--color-gold)",
            }}
          >
            <p className="text-sm" style={{ color: "#92680B" }}>
              Classify authors for better results
            </p>
          </div>
        )}
      </div>
    );
  }

  // ── Delta first-upload state ──────────────────────────────────────────────

  if (showDeltaFirstUpload) {
    return (
      <div className="flex flex-col gap-3">
        {/* Primary action */}
        <button
          onClick={handleRunDelta}
          disabled={isLoading}
          className={cn(
            "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5",
            "bg-primary text-primary-foreground text-sm font-medium",
            "transition-all duration-150",
            "hover:bg-[var(--primary-hover)] active:scale-[0.98]",
            "disabled:opacity-50 disabled:pointer-events-none",
          )}
        >
          {isLoading ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Sparkles size={14} strokeWidth={2.5} />
          )}
          Review counterparty changes
        </button>

        {/* Counterparty names */}
        {counterpartyNames.length > 0 && (
          <p
            className="text-sm"
            style={{ color: "var(--text-secondary)" }}
          >
            {counterpartyNames.join(", ")}
          </p>
        )}

        {/* Optional date picker */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="delta-since-date"
            className="text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            Since
          </label>
          <input
            id="delta-since-date"
            type="date"
            value={baselineDate}
            onChange={(e) => setBaselineDate(e.target.value)}
            className={cn(
              "rounded-lg border px-3 py-2 text-[15px] font-sans",
              "transition-all duration-150",
              "focus:outline-none focus:ring-[3px]",
            )}
            style={{
              borderColor: "var(--border-default)",
              color: "var(--text-primary)",
            }}
            // Focus styles handled via CSS — ring-primary/10 applied below
          />
        </div>

        {/* Ghost link */}
        <button
          onClick={onRunFull}
          disabled={isLoading}
          className={cn(
            "self-start text-sm transition-colors duration-150",
            "text-muted-foreground hover:text-foreground hover:underline",
            "disabled:opacity-50 disabled:pointer-events-none",
          )}
        >
          Run full review instead
        </button>
      </div>
    );
  }

  // ── Delta with history state ──────────────────────────────────────────────

  if (showDeltaWithHistory) {
    return (
      <div className="flex flex-col gap-3">
        {/* Primary action */}
        <button
          onClick={handleRunDelta}
          disabled={isLoading}
          className={cn(
            "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-2.5",
            "bg-primary text-primary-foreground text-sm font-medium",
            "transition-all duration-150",
            "hover:bg-[var(--primary-hover)] active:scale-[0.98]",
            "disabled:opacity-50 disabled:pointer-events-none",
          )}
        >
          {isLoading ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Sparkles size={14} strokeWidth={2.5} />
          )}
          Review changes
        </button>

        {/* Date picker — defaults to last analysis date */}
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor="delta-baseline-date"
            className="text-xs"
            style={{ color: "var(--text-tertiary)" }}
          >
            Since
          </label>
          <input
            id="delta-baseline-date"
            type="date"
            value={baselineDate}
            onChange={(e) => setBaselineDate(e.target.value)}
            className={cn(
              "rounded-lg border px-3 py-2 text-[15px] font-sans",
              "transition-all duration-150",
              "focus:outline-none focus:ring-[3px]",
            )}
            style={{
              borderColor: "var(--border-default)",
              color: "var(--text-primary)",
            }}
          />
        </div>

        {/* Party filter — segmented control (only if partyMap exists) */}
        {hasPartyMap && (
          <div
            className="flex rounded-lg border p-0.5"
            style={{
              borderColor: "var(--border-default)",
              backgroundColor: "var(--bg-surface)",
            }}
          >
            <button
              type="button"
              onClick={() => setPartyFilter("all")}
              className={cn(
                "flex flex-1 items-center justify-center rounded-md px-3 py-1",
                "text-[11px] font-medium transition-colors duration-150",
                partyFilter === "all"
                  ? "bg-[var(--color-lavender-light)] text-[#7C78B8]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setPartyFilter("counterparty")}
              className={cn(
                "flex flex-1 items-center justify-center rounded-md px-3 py-1",
                "text-[11px] font-medium transition-colors duration-150",
                partyFilter === "counterparty"
                  ? "bg-[var(--color-lavender-light)] text-[#7C78B8]"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              Counterparty
            </button>
          </div>
        )}

        {/* Ghost link */}
        <button
          onClick={onRunFull}
          disabled={isLoading}
          className={cn(
            "self-start text-sm transition-colors duration-150",
            "text-muted-foreground hover:text-foreground hover:underline",
            "disabled:opacity-50 disabled:pointer-events-none",
          )}
        >
          Run full review instead
        </button>
      </div>
    );
  }

  // Fallback — should not be reachable
  return null;
}
