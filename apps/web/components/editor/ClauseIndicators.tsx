"use client";

/**
 * ClauseIndicators — continuous left-margin spine showing clause-level AI
 * review status.
 *
 * Renders one unbroken vertical line per page, with the color changing at
 * each clause boundary based on its review status. The spine runs from the
 * first analyzed clause to the last, with natural breaks between pages.
 *
 * Visual spec:
 *   - Acceptable: 2px muted sage (barely visible — ambient)
 *   - Critical:   3px red (pops by contrast)
 *   - Notable:    3px amber
 *   - Informational: 2px gray
 *   - Resolved:   2px green
 *
 * The spine sits 8px to the left of text content, creating a "health
 * thermometer" that's scannable at a glance.
 *
 * Only shown when AI review results are available (reviewStatus === "success").
 * Clicking a finding segment opens the AI Review panel tab and scrolls to
 * the finding card.
 */

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import type { Editor } from "@tiptap/react";
import type {
  AnchorMap,
  ContractReviewResult,
  AiAnalysisStatus,
} from "./hooks/useAiAnalysis";
import { findingKey } from "./hooks/useAiAnalysis";
import { computeClauseStatuses, type ClauseStatus } from "@/lib/ai/clause-status";
import { buildLiveAnchorPositions } from "@/lib/ai/anchor-positions";

// ─── Types ──────────────────────────────────────────────────────────────────────

/** A single colored segment of the continuous spine. */
interface SpineSegment {
  anchorId: string;
  top: number;
  height: number;
  left: number;
  status: ClauseStatus;
}

interface ClauseIndicatorsProps {
  editor: Editor | null;
  reviewResult: ContractReviewResult | null;
  anchorMap: AnchorMap | null;
  dismissedFindings: Set<string>;
  appliedFindings: Set<string>;
  reviewStatus: AiAnalysisStatus;
  onIndicatorClick: (anchorId: string) => void;
  /** When true, all finding bars play a one-time pulse animation. */
  pulse?: boolean;
  /** Called when the pulse animation ends (to reset the flag). */
  onPulseComplete?: () => void;
}

// ─── Segment Component ──────────────────────────────────────────────────────────

function SpineSegmentBar({
  segment,
  label,
  onClick,
  pulseClass,
}: {
  segment: SpineSegment;
  label: string;
  onClick: () => void;
  pulseClass?: string | undefined;
}) {
  const [hovered, setHovered] = useState(false);
  const { status } = segment;
  const isClickable = status.state !== "acceptable";

  const barClass =
    status.state === "finding"
      ? `clause-bar--${status.severity}`
      : `clause-bar--${status.state}`;

  return (
    <div
      className="absolute"
      style={{
        top: `${segment.top}px`,
        left: `${segment.left}px`,
        height: `${segment.height}px`,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div
        className={`clause-bar ${barClass}${pulseClass ? ` ${pulseClass}` : ""}`}
        style={{ height: "100%" }}
        onClick={isClickable ? (e) => { e.stopPropagation(); onClick(); } : undefined}
        role={isClickable ? "button" : undefined}
        aria-label={
          status.state === "acceptable"
            ? `Reviewed: ${label}`
            : status.state === "resolved"
              ? `Resolved: ${label}`
              : `${status.severity} finding: ${label}`
        }
      />

      {/* Tooltip */}
      {hovered && isClickable && (
        <div className="absolute left-3 top-0 z-30 whitespace-nowrap rounded-md bg-foreground/90 px-2 py-1 text-[11px] font-medium text-white shadow-sm pointer-events-none">
          {status.state === "resolved" && "Resolved"}
          {status.state === "finding" && (
            <>
              <span className="capitalize">{status.severity}</span>
              {status.count > 1 && ` (${status.count})`}
            </>
          )}
          {label && (
            <span className="text-white/60"> &middot; {label}</span>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Anchor position with page info ─────────────────────────────────────────────

interface AnchorPosition {
  anchorId: string;
  /** Canvas-relative top of the block element */
  blockTop: number;
  /** Canvas-relative bottom of the block element */
  blockBottom: number;
  /** Canvas-relative left of the text content (consistent per page) */
  left: number;
  /** Which .editor-page DOM element this anchor belongs to */
  pageEl: HTMLElement;
  /** Canvas-relative top of the page's content area */
  pageContentTop: number;
  /** Canvas-relative bottom of the page's content area */
  pageContentBottom: number;
}

/**
 * Resolve all anchor positions with page boundary information.
 * Returns sorted by blockTop.
 */
function resolveAllAnchorPositions(
  editor: Editor,
  anchorIds: string[],
  livePositions: Map<string, number>,
  canvasRect: DOMRect,
  scrollTop: number,
): AnchorPosition[] {
  const results: AnchorPosition[] = [];

  for (const anchorId of anchorIds) {
    const pos = livePositions.get(anchorId);
    if (pos === undefined) continue;

    try {
      const contentPos = pos + 1;

      const domAtPos = editor.view.domAtPos(contentPos);
      const domNode =
        domAtPos.node instanceof HTMLElement
          ? domAtPos.node
          : domAtPos.node.parentElement;
      if (!domNode) continue;

      const blockEl =
        domNode.closest("p, h1, h2, h3, h4, h5, h6") as HTMLElement | null;
      if (!blockEl) continue;

      const blockRect = blockEl.getBoundingClientRect();
      if (blockRect.height === 0) continue;

      // Find the page this anchor belongs to
      const pageEl = blockEl.closest(".editor-page") as HTMLElement | null;
      if (!pageEl) continue;

      const pageContentEl = pageEl.querySelector(".editor-page-content") as HTMLElement | null;
      if (!pageContentEl) continue;

      const pageContentRect = pageContentEl.getBoundingClientRect();

      results.push({
        anchorId,
        blockTop: blockRect.top - canvasRect.top + scrollTop,
        blockBottom: blockRect.bottom - canvasRect.top + scrollTop,
        left: blockRect.left - canvasRect.left - 16,
        pageEl,
        pageContentTop: pageContentRect.top - canvasRect.top + scrollTop,
        pageContentBottom: pageContentRect.bottom - canvasRect.top + scrollTop,
      });
    } catch {
      // Position not mounted
    }
  }

  // Sort by vertical position
  results.sort((a, b) => a.blockTop - b.blockTop);
  return results;
}

/**
 * Build continuous spine segments from sorted anchor positions.
 *
 * For each anchor, the segment starts at its blockTop and extends down to
 * the next anchor's blockTop (or its own blockBottom if it's the last on
 * the page). Segments are clipped to page content boundaries.
 */
function buildSpineSegments(
  anchors: AnchorPosition[],
  statuses: Map<string, ClauseStatus>,
): SpineSegment[] {
  if (anchors.length === 0) return [];

  const segments: SpineSegment[] = [];

  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i]!;
    const status = statuses.get(anchor.anchorId);
    if (!status) continue;

    // Segment starts at this anchor's block top
    let segTop = anchor.blockTop;

    // Segment ends at the next anchor's block top (if same page),
    // or at this anchor's block bottom (if last on page or last overall)
    let segBottom: number;

    const next = anchors[i + 1];
    if (next && next.pageEl === anchor.pageEl) {
      // Next anchor is on the same page — extend to its top
      segBottom = next.blockTop;
    } else {
      // Last anchor on this page — extend to its own block bottom
      segBottom = anchor.blockBottom;
    }

    // Clip to page content bounds
    segTop = Math.max(segTop, anchor.pageContentTop);
    segBottom = Math.min(segBottom, anchor.pageContentBottom);

    const height = segBottom - segTop;
    if (height <= 0) continue;

    segments.push({
      anchorId: anchor.anchorId,
      top: segTop,
      height,
      left: anchor.left,
      status,
    });
  }

  return segments;
}

// ─── Main Component ─────────────────────────────────────────────────────────────

export function ClauseIndicators({
  editor,
  reviewResult,
  anchorMap,
  dismissedFindings,
  appliedFindings,
  reviewStatus,
  onIndicatorClick,
  pulse = false,
  onPulseComplete,
}: ClauseIndicatorsProps) {
  const [segments, setSegments] = useState<SpineSegment[]>([]);
  const rafRef = useRef<number | null>(null);

  // Compute clause statuses (pure, memoized)
  const clauseStatuses = useMemo(() => {
    if (!reviewResult || !anchorMap) return new Map<string, ClauseStatus>();
    return computeClauseStatuses(
      anchorMap,
      reviewResult.findings,
      dismissedFindings,
      appliedFindings,
      findingKey,
    );
  }, [reviewResult, anchorMap, dismissedFindings, appliedFindings]);

  // Build tooltip labels from findings
  const tooltipLabels = useMemo(() => {
    const labels = new Map<string, string>();
    if (!reviewResult) return labels;
    for (const f of reviewResult.findings) {
      if (!labels.has(f.anchorId)) {
        labels.set(f.anchorId, f.clause || "");
      }
    }
    return labels;
  }, [reviewResult]);

  // Build the continuous spine
  const recalculate = useCallback(() => {
    if (!editor || editor.isDestroyed || clauseStatuses.size === 0) {
      setSegments([]);
      return;
    }

    const livePositions = buildLiveAnchorPositions(editor);
    const canvas = editor.view.dom.closest(".editor-canvas") as HTMLElement | null;
    if (!canvas) return;

    const canvasRect = canvas.getBoundingClientRect();
    const scrollTop = canvas.scrollTop;

    // Resolve all anchor positions with page info
    const anchorIds = Array.from(clauseStatuses.keys());
    const anchorPositions = resolveAllAnchorPositions(
      editor, anchorIds, livePositions, canvasRect, scrollTop,
    );

    // Build continuous segments
    const newSegments = buildSpineSegments(anchorPositions, clauseStatuses);

    // Viewport culling
    const viewportTop = scrollTop - 200;
    const viewportBottom = scrollTop + canvasRect.height + 200;
    const visible = newSegments.filter(
      (s) => s.top + s.height >= viewportTop && s.top <= viewportBottom,
    );

    setSegments(visible);
  }, [editor, clauseStatuses]);

  // Recalculate on scroll, resize, and editor changes
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;

    const update = () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(recalculate);
    };

    editor.on("transaction", update);
    update();

    let canvas: HTMLElement | null = null;
    try {
      canvas = editor.view.dom.closest(".editor-canvas") as HTMLElement | null;
    } catch {
      // editor not mounted yet
    }

    if (canvas) {
      canvas.addEventListener("scroll", update, { passive: true });
    }

    // ResizeObserver catches layout changes from panel open/close —
    // the canvas width changes but no scroll or transaction fires.
    let resizeObserver: ResizeObserver | undefined;
    if (canvas) {
      resizeObserver = new ResizeObserver(update);
      resizeObserver.observe(canvas);
    }

    return () => {
      editor.off("transaction", update);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (canvas) canvas.removeEventListener("scroll", update);
      resizeObserver?.disconnect();
    };
  }, [editor, recalculate]);

  // Auto-clear pulse after animation duration (1.5s)
  useEffect(() => {
    if (!pulse || !onPulseComplete) return;
    const timer = setTimeout(onPulseComplete, 1500);
    return () => clearTimeout(timer);
  }, [pulse, onPulseComplete]);

  // Don't render if no review results
  if (reviewStatus !== "success" || clauseStatuses.size === 0) {
    return null;
  }

  return (
    <>
      {segments.map((seg, i) => {
        const label = tooltipLabels.get(seg.anchorId) ?? "";
        const shouldPulse = pulse && seg.status.state === "finding";

        return (
          <SpineSegmentBar
            key={`${seg.anchorId}-${i}`}
            segment={seg}
            label={label}
            pulseClass={shouldPulse ? "clause-bar--pulse" : undefined}
            onClick={() => {
              if (seg.status.state !== "acceptable") {
                onIndicatorClick(seg.anchorId);
              }
            }}
          />
        );
      })}
    </>
  );
}
