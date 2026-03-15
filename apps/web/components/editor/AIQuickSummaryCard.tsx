"use client";

/**
 * AIQuickSummaryCard — left-margin wizard card shown after party confirmation.
 *
 * Part of the post-upload AI wizard flow:
 *   1. Party confirmation card → user confirms
 *   2. THIS CARD — quick summary + "Run Deep Analysis" CTA
 *   3. Loading state (on top of summary, summary stays visible) → cycling messages
 *   4. Auto-dismisses when analysis completes (AIReviewCompletionCard takes over)
 *
 * Draggable: user can grab the card header and reposition it anywhere.
 *
 * Sizing: max-height is 75% of the editor canvas area (below toolbar to
 * bottom of viewport). Vertically centered within that canvas area.
 * Scrollable when content exceeds max-height.
 *
 * DESIGN.md compliance:
 *   - Eyebrow: 11px/500/uppercase/tracking-[0.1em]/text-primary
 *   - Body: text-muted-foreground (single level)
 *   - Max 2 font sizes per component
 *   - shadow-[0_1px_3px_rgba(120,100,80,0.08)] only
 *   - No card-within-card
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, X, AlertTriangle, GripHorizontal } from "lucide-react";
import type { QuickScanResult } from "@/lib/ai/schemas";
import type { AiAnalysisStatus } from "./hooks/useAiAnalysis";
import { CompactLoadingState, RISK_STYLES } from "./AILoadingState";
import { Badge } from "@/components/ui/badge";

// ─── Props ──────────────────────────────────────────────────────────────────────

interface AIQuickSummaryCardProps {
  quickScan: QuickScanResult;
  reviewStatus: AiAnalysisStatus;
  onAnalyze: () => void;
  onDismiss: () => void;
  /** Left position in px (viewport-relative) */
  left: number;
  /** Top edge of the editor canvas in px (viewport-relative) */
  canvasTop: number;
  /** Height of the editor canvas in px */
  canvasHeight: number;
}

// ─── Component ──────────────────────────────────────────────────────────────────

export function AIQuickSummaryCard({
  quickScan,
  reviewStatus,
  onAnalyze,
  onDismiss,
  left,
  canvasTop,
  canvasHeight,
}: AIQuickSummaryCardProps) {
  // Fade-in on mount
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // ── Dragging ────────────────────────────────────────────────────────────────
  const [position, setPosition] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Max height: 75% of canvas area
  const maxHeight = Math.floor(canvasHeight * 0.75);
  // Default position: centered vertically in the canvas area
  const defaultY = canvasTop + Math.floor((canvasHeight - maxHeight) / 2);

  const getPosition = useCallback(() => {
    if (position) return position;
    return { x: left, y: defaultY };
  }, [position, left, defaultY]);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault();
    const pos = getPosition();
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, [getPosition]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPosition({
      x: dragRef.current.origX + dx,
      y: dragRef.current.origY + dy,
    });
  }, []);

  const handlePointerUp = useCallback(() => {
    dragRef.current = null;
  }, []);

  const pos = getPosition();
  const riskLevel = quickScan.overallRisk;
  const riskStyle = RISK_STYLES[riskLevel];
  const isLoading = reviewStatus === "loading";
  const isError = reviewStatus === "error";

  return (
    <div
      ref={cardRef}
      className="fixed z-50 w-[320px] rounded-xl border border-[var(--border-default)] bg-[oklch(0.99_0.002_85_/_0.95)] shadow-[0_1px_3px_rgba(120,100,80,0.08)] backdrop-blur-xl flex flex-col"
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        maxHeight: `${maxHeight}px`,
        opacity: visible ? 1 : 0,
        transition: dragRef.current ? "none" : "opacity 300ms ease-out",
      }}
    >
      {/* ── Drag handle + close (sticky header, not scrollable) ────────────── */}
      <div
        className="flex items-center justify-between px-6 pt-4 pb-2 cursor-grab active:cursor-grabbing select-none shrink-0"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <div className="flex items-center gap-1.5">
          <GripHorizontal size={14} className="text-foreground/20" strokeWidth={2} />
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
            Quick Summary
          </p>
        </div>
        {!isLoading && (
          <button
            onClick={onDismiss}
            className="flex h-5 w-5 items-center justify-center rounded text-muted-foreground transition-colors hover:text-foreground"
            aria-label="Dismiss"
          >
            <X size={14} strokeWidth={2.5} />
          </button>
        )}
      </div>

      {/* ── Loading state (below header, above summary) ──────────────────── */}
      {isLoading && (
        <div className="shrink-0 border-b border-[var(--border-subtle)]">
          <CompactLoadingState />
        </div>
      )}

      {/* ── CTA / Error (above summary, not scrollable) ────────────────── */}
      {isError ? (
        <div className="shrink-0 px-6 pb-4 pt-2 flex flex-col items-center gap-2 text-center border-b border-[var(--border-subtle)]">
          <p className="text-sm font-medium text-foreground">Analysis failed</p>
          <p className="text-[13px] text-muted-foreground leading-relaxed">
            Something went wrong. Please try again.
          </p>
          <button
            onClick={onAnalyze}
            className="mt-1 inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Retry
          </button>
        </div>
      ) : !isLoading ? (
        <div className="shrink-0 px-6 pb-4 pt-2 border-b border-[var(--border-subtle)]">
          <button
            onClick={onAnalyze}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-primary px-5 py-2.5 text-[13px] font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            <Sparkles size={14} strokeWidth={2.5} />
            Run AI Review
          </button>
          <p className="mt-2 text-center text-[11px] text-[var(--text-quaternary)] leading-relaxed">
            Goes clause-by-clause and drops suggestions right into your doc. The summary above is just the trailer.
          </p>
        </div>
      ) : null}

      {/* ── Scrollable summary body ──────────────────────────────────────── */}
      <div className="overflow-y-auto min-h-0 p-6 pt-4">
        {/* Badges */}
        <div className="flex flex-wrap items-center gap-2 mb-4">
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
          <ul className="space-y-1.5 mb-4">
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
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[var(--color-gold)]" strokeWidth={2} />
                <span className="leading-relaxed">{flag}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
