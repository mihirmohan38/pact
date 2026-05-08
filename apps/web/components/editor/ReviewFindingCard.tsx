"use client";

/**
 * ReviewFindingCard — individual AI review finding card.
 *
 * Renders in the AIReviewPanel as a card with two disclosure levels:
 *
 *   - Collapsed: severity badge + clause name + one-line finding + action buttons
 *   - Level 1 (first expand): rationale + current/suggested language + actions
 *   - Level 2 ("More context"): negotiability + team escalation tags + customer data
 *
 * Critical findings default to Level 1. Notable/informational default to collapsed.
 *
 * States:
 *   - active: default, interactive
 *   - applied: shows "Applied" checkmark, auto-collapsed, muted
 *   - accepted: shows "Accepted" checkmark, auto-collapsed, muted
 *   - (both applied and accepted are filtered/muted by parent)
 *
 * DESIGN.md compliance:
 *   - Three text color levels only
 *   - Inter (font-sans) for all UI text
 *   - No card-within-card
 *   - Severity colors: red (critical), amber (notable), gray (informational)
 */

import { useState } from "react";
import { Check, ShieldCheck, Sparkles, Trash2, Plus, ChevronDown, RotateCcw } from "lucide-react";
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
  critical: "bg-[var(--severity-critical)]",
  notable: "bg-[var(--severity-notable)]",
  informational: "bg-[var(--severity-informational)]",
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
  /** Pre-computed unique key for this finding (from parent's findingKey()) */
  findingKey: string;
  isApplied: boolean;
  isDismissed: boolean;
  isActive?: boolean;
  /** When true, action buttons are disabled (e.g., viewing historical analysis). */
  isReadOnly?: boolean;
  onApply: (finding: ReviewFinding, key: string) => void;
  onAcceptRisk: (key: string) => void;
  onReopen: (key: string) => void;
  onGoTo: (anchorId: string) => void;
}

// ─── Component ──────────────────────────────────────────────────────────────────

export function ReviewFindingCard({
  finding,
  findingKey: fKey,
  isApplied,
  isDismissed,
  isActive = false,
  isReadOnly = false,
  onApply,
  onAcceptRisk,
  onReopen,
  onGoTo,
}: ReviewFindingCardProps) {
  // Critical findings default to Level 1 expanded, others collapsed.
  const isResolved = isApplied || isDismissed;
  const [level, setLevel] = useState<0 | 1 | 2>(
    finding.severity === "critical" && !isResolved ? 1 : 0,
  );
  const showLevel1 = level >= 1 && !isResolved;
  const showLevel2 = level >= 2 && !isResolved;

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

  // Level 2 has content worth showing
  const hasLevel2Content =
    finding.negotiability !== undefined ||
    finding.escalateTo.length > 0 ||
    finding.customerData;

  // Toggle between levels: 0 → 1 → 2 → 0
  const handleToggle = () => {
    if (level === 0) setLevel(1);
    else if (level === 1 && hasLevel2Content) setLevel(2);
    else setLevel(0);
  };

  return (
    <CardShell
      isActive={isActive}
      accentColor={SEVERITY_ACCENT[finding.severity]}
      onClick={() => onGoTo(finding.anchorId)}
      data-anchor-id={finding.anchorId}
      className={cn(isResolved && "opacity-60")}
    >
      {/* ── Header row ────────────────────────────────────────────────────── */}
      <div className="flex items-start gap-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <SeverityBadge severity={finding.severity} />
          <span className="text-[11px] font-medium text-[var(--text-quaternary)] shrink-0">
            {CATEGORY_LABELS[finding.category]}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isApplied && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[oklch(0.45_0.15_145)]">
              <Check size={11} strokeWidth={2.5} />
              Applied
            </span>
          )}
          {isDismissed && (
            <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-[oklch(0.45_0.15_145)]">
              <ShieldCheck size={11} strokeWidth={2.5} />
              Risk accepted
            </span>
          )}
          {isResolved && !isReadOnly && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onReopen(fKey);
              }}
              className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors duration-150 ml-1"
              title="Reopen this finding"
            >
              <RotateCcw size={10} strokeWidth={2.5} />
            </button>
          )}
          {!isResolved && <ExpandToggle expanded={level > 0} onToggle={handleToggle} />}
        </div>
      </div>

      {/* ── Clause name ───────────────────────────────────────────────────── */}
      {finding.clause && (
        <p className="mt-1 text-[13px] font-medium text-foreground">
          {finding.clause}
        </p>
      )}

      {/* ── One-line finding ──────────────────────────────────────────────── */}
      <p className="mt-1.5 text-sm text-muted-foreground leading-[1.55]">
        {finding.finding}
      </p>

      {/* ── Collapsed action row (Level 0) ────────────────────────────────── */}
      {!showLevel1 && !isResolved && !isReadOnly && (
        <div className="mt-3 flex items-center gap-1.5">
          {hasAction && (
            <ActionButton onClick={() => onApply(finding, fKey)} variant="primary">
              <ActionIcon size={10} strokeWidth={2.5} />
              {actionLabel}
            </ActionButton>
          )}
          <ActionButton onClick={() => onAcceptRisk(fKey)}>
            Accept risk
          </ActionButton>
        </div>
      )}

      {/* ── Level 1: rationale + language + actions ───────────────────────── */}
      {showLevel1 && (
        <div className="mt-4 space-y-4">
          {/* Rationale */}
          <div>
            <p className="text-[11px] font-medium text-[var(--text-quaternary)] mb-1">
              Why it matters
            </p>
            <p className="text-[13px] text-muted-foreground leading-relaxed">
              {finding.rationale}
            </p>
          </div>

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

          {/* Level 2 toggle */}
          {hasLevel2Content && !showLevel2 && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                setLevel(2);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors duration-150"
            >
              More context
              <ChevronDown size={11} strokeWidth={2.5} />
            </button>
          )}

          {/* ── Level 2: negotiability + escalation + customer data ──────── */}
          {showLevel2 && (
            <div className="space-y-3 pt-1 border-t border-[var(--border-subtle)]">
              {/* Negotiability */}
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] font-medium text-[var(--text-quaternary)]">
                  Negotiability:
                </span>
                <NegotiabilityBadge level={finding.negotiability} />
              </div>

              {/* Customer data flag */}
              {finding.customerData && (
                <div className="flex items-center gap-2.5">
                  <span className="text-[11px] font-medium text-[var(--text-quaternary)]">
                    Involves:
                  </span>
                  <span className="text-[11px] font-medium text-[var(--text-tertiary)]">
                    Customer / personal data
                  </span>
                </div>
              )}

              {/* Team escalation tags */}
              {finding.escalateTo.length > 0 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-medium text-[var(--text-quaternary)]">
                    Escalate to:
                  </span>
                  {finding.escalateTo.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center rounded-md bg-[oklch(0.96_0.01_0)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-tertiary)]"
                    >
                      {TEAM_TAG_LABELS[tag] ?? tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Action row */}
          <div className="flex items-center gap-1.5 pt-1">
            {!isReadOnly && hasAction && (
              <ActionButton onClick={() => onApply(finding, fKey)} variant="primary">
                <ActionIcon size={10} strokeWidth={2.5} />
                {actionLabel}
              </ActionButton>
            )}
            {!isReadOnly && (
              <ActionButton onClick={() => onAcceptRisk(fKey)}>
                Accept risk
              </ActionButton>
            )}
            <GoToButton onClick={() => onGoTo(finding.anchorId)} />
          </div>
        </div>
      )}
    </CardShell>
  );
}
