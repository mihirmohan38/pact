"use client";

/**
 * AnalysisHistoryDropdown — dropdown for selecting past AI analysis runs.
 *
 * Shows a list of analysis entries with type badge, date, finding count,
 * and action summary. Uses a simple click-outside pattern since no Popover
 * primitive is available.
 *
 * Personality: LOW (AI findings context).
 * DESIGN.md: lavender for AI elements, warm shadows, Inter for UI text,
 *   JetBrains Mono for dates/stats, max two text tiers per component.
 */

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Types ────────────────────────────────────────────────────────────────────

import type { AnalysisHistoryEntry } from "../hooks/useAiAnalysis";
export type { AnalysisHistoryEntry };

interface AnalysisHistoryDropdownProps {
  history: AnalysisHistoryEntry[];
  selectedId: string | null;
  onSelect: (analysisId: string) => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Format an ISO date string to "Mar 14, 2026" per voice-and-tone.md.
 * Falls back to the raw string if parsing fails.
 */
function formatDate(isoString: string): string {
  const date = new Date(isoString);
  if (isNaN(date.getTime())) return isoString;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/** Build action summary text from findingActions. */
function buildActionSummary(
  findingActions: Record<string, unknown>,
): string | null {
  const entries = Object.values(findingActions);
  if (entries.length === 0) return null;

  let applied = 0;
  let dismissed = 0;
  for (const entry of entries) {
    // Handle both v1 (string) and v2 ({ action: string }) formats.
    const action =
      typeof entry === "string"
        ? entry
        : typeof entry === "object" && entry !== null && "action" in entry
          ? (entry as { action: string }).action
          : null;
    if (action === "applied") applied++;
    else if (action === "dismissed" || action === "accepted_risk") dismissed++;
  }

  const parts: string[] = [];
  if (applied > 0) parts.push(`${applied} applied`);
  if (dismissed > 0) parts.push(`${dismissed} dismissed`);

  return parts.length > 0 ? parts.join(" \u00B7 ") : null;
}

// ─── Component ────────────────────────────────────────────────────────────────

export function AnalysisHistoryDropdown({
  history,
  selectedId,
  onSelect,
}: AnalysisHistoryDropdownProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // ── Click outside handler ─────────────────────────────────────────────────

  useEffect(() => {
    if (!isOpen) return;

    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleSelect = useCallback(
    (id: string) => {
      onSelect(id);
      setIsOpen(false);
    },
    [onSelect],
  );

  const toggleOpen = useCallback(() => {
    setIsOpen((prev) => !prev);
  }, []);

  // ── Derived ───────────────────────────────────────────────────────────────

  const selectedEntry = useMemo(
    () => history.find((h) => h.id === selectedId) ?? null,
    [history, selectedId],
  );

  const triggerLabel = useMemo(() => {
    if (!selectedEntry) return "Select analysis";
    const date = formatDate(selectedEntry.createdAt);
    const type = selectedEntry.analysisType === "delta" ? "Delta" : "Full";
    return `${date} \u2014 ${type}`;
  }, [selectedEntry]);

  // ── Render ────────────────────────────────────────────────────────────────

  if (history.length === 0) return null;

  return (
    <div ref={containerRef} className="relative inline-block">
      {/* ── Trigger button ─────────────────────────────────────────────── */}
      <button
        onClick={toggleOpen}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5",
          "text-sm text-foreground",
          "transition-colors duration-150",
          "hover:bg-[var(--bg-surface)]",
        )}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
      >
        <span>{triggerLabel}</span>
        <ChevronDown
          size={12}
          className={cn(
            "transition-transform duration-150 ease-out",
            isOpen && "rotate-180",
          )}
          style={{ color: "var(--text-tertiary)" }}
        />
      </button>

      {/* ── Dropdown panel ─────────────────────────────────────────────── */}
      {isOpen && (
        <div
          className={cn(
            "absolute left-0 top-full z-50 mt-1",
            "w-[260px] max-h-[280px] overflow-y-auto",
            "rounded-xl border",
            "animate-spring-in",
          )}
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-default)",
            boxShadow: "var(--shadow-warm-lg)",
          }}
          role="listbox"
          aria-label="Analysis history"
        >
          {history.map((entry, index) => {
            const isSelected = entry.id === selectedId;
            const isLast = index === history.length - 1;
            const actionSummary = buildActionSummary(entry.findingActions);

            return (
              <button
                key={entry.id}
                onClick={() => handleSelect(entry.id)}
                role="option"
                aria-selected={isSelected}
                className={cn(
                  "flex w-full flex-col gap-1 px-4 py-3 text-left",
                  "transition-colors duration-150",
                  !isLast && "border-b",
                  isSelected
                    ? "bg-[var(--color-lavender-light)]"
                    : "hover:bg-[var(--bg-surface)]",
                )}
                style={{
                  borderColor: isLast ? undefined : "var(--border-subtle)",
                }}
              >
                {/* Row 1: badge + date */}
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-md px-2 py-0.5 text-xs font-medium uppercase"
                    style={{
                      backgroundColor: "var(--color-lavender-light)",
                      color: "#7C78B8",
                    }}
                  >
                    {entry.analysisType === "delta" ? "DELTA" : "FULL"}
                  </span>
                  <span
                    className="font-mono text-[13px]"
                    style={{ color: "var(--text-primary)" }}
                  >
                    {formatDate(entry.createdAt)}
                  </span>
                </div>

                {/* Row 2: finding count */}
                <p
                  className="text-xs"
                  style={{ color: "var(--text-tertiary)" }}
                >
                  {entry.findingCount}{" "}
                  {entry.findingCount === 1 ? "finding" : "findings"}
                </p>

                {/* Row 3: action summary (if any) */}
                {actionSummary && (
                  <p
                    className="text-xs"
                    style={{ color: "var(--text-quaternary)" }}
                  >
                    {actionSummary}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
