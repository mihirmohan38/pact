"use client";

/**
 * ReviewFindingCard — individual AI review finding card.
 *
 * Renders in the AIReviewPanel as a card with two modes:
 *   - Collapsed: severity badge + clause ref + one-line finding + action buttons
 *   - Expanded: full detail with rationale, negotiability,
 *     current/suggested language, customer data flag, team tags, and action buttons
 *
 * v2 changes:
 *   - Added: `delete` category, `customerData` indicator, `escalateTo` team tags
 *   - Removed: `marketStandard`, `fallbackLanguage` (benchmarks baked into prompt;
 *     fallback is a future on-demand feature)
 *
 * Critical findings default to expanded. Notable/informational default to collapsed.
 *
 * States:
 *   - active: default, interactive
 *   - applied: shows checkmark, auto-collapsed, muted
 *   - dismissed: removed from view (filtered by parent)
 *
 * DESIGN.md compliance:
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 *   - No card-within-card
 *   - Severity colors: red (critical), amber (notable), gray (informational)
 */

import { useState } from "react";
import { Check, Sparkles, Trash2, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ReviewFinding } from "./hooks/useAiAnalysis";
import {
  CardShell,
  ExpandToggle,
  GoToButton,
  ActionButton,
  SeverityBadge,
  NegotiabilityBadge,
  QuotedLanguage,
} from "./CardPrimitives";

// ─── Severity accent colors for the active card left bar ────────────────────────

const SEVERITY_ACCENT: Record<ReviewFinding["severity"], string> = {
  critical: "bg-[oklch(0.55_0.18_25)]",
  notable: "bg-[oklch(0.55_0.12_70)]",
  informational: "bg-[oklch(0.55_0.05_0)]",
};

// ─── Category labels ────────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<ReviewFinding["category"], string> = {
  risk: "Risk",
  one_sided: "One-sided",
  missing: "Missing clause",
  vague: "Vague language",
  consistency: "Consistency",
  delete: "Remove",
};

// ─── Team tag labels ────────────────────────────────────────────────────────────

const TEAM_TAG_LABELS: Record<string, string> = {
  legal: "Legal",
  privacy: "Privacy",
  compliance: "Compliance",
  fincrime: "FinCrime",
  finance: "Finance",
  engineering: "Engineering",
  security: "Security",
  commercial: "Commercial",
};

// ─── Props ──────────────────────────────────────────────────────────────────────

interface ReviewFindingCardProps {
  finding: ReviewFinding;
  isApplied: boolean;
  isActive?: boolean;
  onApply: (finding: ReviewFinding) => void;
  onDismiss: (anchorId: string) => void;
  onGoTo: (anchorId: string) => void;
}

// ─── Component ──────────────────────────────────────────────────────────────────

export function ReviewFindingCard({
  finding,
  isApplied,
  isActive = false,
  onApply,
  onDismiss,
  onGoTo,
}: ReviewFindingCardProps) {
  // Critical findings default to expanded, others collapsed.
  const [expanded, setExpanded] = useState(
    finding.severity === "critical" && !isApplied,
  );

  // Applied findings are always collapsed and muted.
  const showExpanded = expanded && !isApplied;

  const hasSuggestedLanguage = finding.suggestedLanguage !== null;
  const hasCurrentLanguage = finding.currentLanguage !== null;
  const isDeleteFinding = finding.category === "delete";
  const isMissingFinding = finding.category === "missing";

  // Action button label and icon based on category
  const actionLabel = isDeleteFinding
    ? "Remove clause"
    : isMissingFinding
      ? "Insert clause"
      : "Apply fix";
  const ActionIcon = isDeleteFinding ? Trash2 : isMissingFinding ? Plus : Sparkles;
  const hasAction = isDeleteFinding ? hasCurrentLanguage : hasSuggestedLanguage;

  return (
    <CardShell
      isActive={isActive}
      accentColor={SEVERITY_ACCENT[finding.severity]}
      onClick={() => onGoTo(finding.anchorId)}
      data-anchor-id={finding.anchorId}
      className={cn(isApplied && "opacity-60")}
    >
      {/* ── Header row ────────────────────────────────────────────────────── */}
      <div className="flex items-start gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <SeverityBadge severity={finding.severity} />
          <span className="text-[11px] font-medium text-foreground/30 shrink-0">
            {CATEGORY_LABELS[finding.category]}
          </span>
          {finding.anchorId && (
            <span className="text-[11px] text-foreground/30 shrink-0 tabular-nums">
              ({finding.anchorId})
            </span>
          )}
          {finding.customerData && (
            <span className="text-[11px] font-medium text-[oklch(0.45_0.12_280)] shrink-0">
              PII
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {isApplied && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[oklch(0.45_0.15_145)]">
              <Check size={11} strokeWidth={2.5} />
              Applied
            </span>
          )}
          {!isApplied && <ExpandToggle expanded={expanded} onToggle={() => setExpanded(!expanded)} />}
        </div>
      </div>

      {/* ── One-line finding ──────────────────────────────────────────────── */}
      <p className="mt-2 text-sm text-foreground leading-[1.55]">
        {finding.finding}
      </p>

      {/* ── Collapsed action row ─────────────────────────────────────────── */}
      {!showExpanded && !isApplied && (
        <div className="mt-3 flex items-center gap-1.5">
          {hasAction && (
            <ActionButton onClick={() => onApply(finding)} variant="primary">
              <ActionIcon size={10} strokeWidth={2.5} />
              {actionLabel}
            </ActionButton>
          )}
          <ActionButton onClick={() => onDismiss(finding.anchorId)}>
            Dismiss
          </ActionButton>
        </div>
      )}

      {/* ── Expanded detail ──────────────────────────────────────────────── */}
      {showExpanded && (
        <div className="mt-4 space-y-4">
          {/* Rationale */}
          <div>
            <p className="text-[11px] font-medium text-foreground/30 mb-1">
              Why it matters
            </p>
            <p className="text-[13px] text-muted-foreground leading-relaxed">
              {finding.rationale}
            </p>
          </div>

          {/* Negotiability */}
          <div className="flex items-center gap-2.5">
            <span className="text-[11px] font-medium text-foreground/30">
              Negotiability:
            </span>
            <NegotiabilityBadge level={finding.negotiability} />
          </div>

          {/* Team escalation tags */}
          {finding.escalateTo.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-medium text-foreground/30">
                Escalate to:
              </span>
              {finding.escalateTo.map((tag) => (
                <span
                  key={tag}
                  className="inline-flex items-center rounded-md bg-[oklch(0.95_0.02_250)] px-1.5 py-0.5 text-[11px] font-medium text-[oklch(0.45_0.08_250)]"
                >
                  {TEAM_TAG_LABELS[tag] ?? tag}
                </span>
              ))}
            </div>
          )}

          {/* Current language */}
          {hasCurrentLanguage && (
            <QuotedLanguage
              label={isDeleteFinding ? "Text to remove" : "Current language"}
              text={finding.currentLanguage!}
              variant="current"
            />
          )}

          {/* Suggested language */}
          {hasSuggestedLanguage && (
            <QuotedLanguage
              label={isMissingFinding ? "Suggested clause" : "Suggested language"}
              text={finding.suggestedLanguage!}
              variant="suggested"
            />
          )}

          {/* Expanded action row */}
          <div className="flex items-center gap-1.5 pt-1">
            {hasAction && (
              <ActionButton onClick={() => onApply(finding)} variant="primary">
                <ActionIcon size={10} strokeWidth={2.5} />
                {actionLabel}
              </ActionButton>
            )}
            <ActionButton onClick={() => onDismiss(finding.anchorId)}>
              Dismiss
            </ActionButton>
            <GoToButton onClick={() => onGoTo(finding.anchorId)} />
          </div>
        </div>
      )}
    </CardShell>
  );
}
