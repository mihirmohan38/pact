"use client";

/**
 * AIAnalysisBubble — left-margin floating card for AI review findings.
 *
 * Opens when the user clicks a clause indicator segment on the left
 * spine. Uses position:fixed (viewport-relative) so the bubble is
 * always fully visible regardless of document scroll position.
 *
 * Layout (optimized for scan → decide → act):
 *   - Header: severity badge + category + [Accept risk] + close
 *   - Clause name + finding summary (always visible)
 *   - Full suggested/current language quote (no truncation, no toggles)
 *   - Apply button (directly after the quote block)
 *   - Metadata inline: negotiability, escalation tags, customer data
 *   - Chat thread + input
 *
 * UX rationale:
 *   - "Accept risk" is in the header: you decide from the summary, not the fix.
 *     Tooltip explains: marks finding as reviewed, no contract changes.
 *   - Everything is visible at once — no hidden toggles or expand/collapse.
 *   - The card scrolls when content exceeds viewport (maxHeight constraint).
 *
 * Chat:
 *   - Intent detection: AI infers clarification vs. refinement from the message.
 *   - Refinements update the Suggested Language block in-place with a "Revised" tag.
 *   - Revision history tracked in React state (ephemeral, not persisted).
 *   - Apply always uses the latest suggestion (including refinements).
 *
 * DESIGN.md compliance:
 *   - Inter (font-sans) for all UI text
 *   - Three text color levels: foreground / muted-foreground / foreground/30
 *   - oklch colors, no opacity soup
 *   - Frosted glass matching existing annotation bubbles
 *   - shadow-sm only, rounded-xl
 *   - border-border dividers only
 */

import { useState, useRef, useEffect, useCallback } from "react";
import {
  X,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Check,
  Sparkles,
  Trash2,
  Plus,
  ArrowRight,
  Loader2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import type { ReviewFinding } from "./hooks/useAiAnalysis";
import { useFindingChat } from "./hooks/useFindingChat";
import {
  SeverityBadge,
  NegotiabilityBadge,
  ActionButton,
} from "./CardPrimitives";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
} from "@/components/ui/tooltip";
import {
  getActionConfig,
  hasLevel2Content as checkLevel2Content,
} from "./ai-bubble-layout";

// ─── Constants ───────────────────────────────────────────────────────────────

const CATEGORY_LABELS: Record<ReviewFinding["category"], string> = {
  risk: "Risk",
  one_sided: "One-sided",
  missing: "Missing clause",
  vague: "Vague language",
  consistency: "Consistency",
  delete: "Remove",
};

const SEVERITY_TOP_BORDER: Record<ReviewFinding["severity"], string> = {
  critical: "border-t-[3px] border-t-[var(--severity-critical)]",
  notable: "border-t-[3px] border-t-[var(--severity-notable)]",
  informational: "border-t-[3px] border-t-[var(--severity-informational)]",
};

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

const ACTION_ICONS = {
  sparkles: Sparkles,
  trash: Trash2,
  plus: Plus,
} as const;

// ─── Types ──────────────────────────────────────────────────────────────────

interface KeyedFinding {
  finding: ReviewFinding;
  key: string;
}

interface AIAnalysisBubbleProps {
  /** All findings for the clicked anchor, with their pre-computed keys */
  findings: KeyedFinding[];
  /** Viewport-relative position for the bubble (position:fixed). */
  position: { left: number; canvasTop: number };
  /** Set of finding keys that have been applied */
  appliedFindings: Set<string>;
  /** Set of finding keys that have been dismissed */
  dismissedFindings: Set<string>;
  /** Apply a finding's suggestion as tracked changes */
  onApply: (finding: ReviewFinding, key: string) => void;
  /** Dismiss the finding — resolves without applying */
  onDismiss: (key: string) => void;
  /** Reopen a previously dismissed or applied finding */
  onReopen: (key: string) => void;
  /** Close the bubble */
  onClose: () => void;
  /** Contract ID for API calls */
  contractId: string;
  /** Contract type (from quick scan) for prompt context */
  contractType: string | null;
}

// ─── Main Component ─────────────────────────────────────────────────────────

export function AIAnalysisBubble({
  findings,
  position,
  appliedFindings,
  dismissedFindings,
  onApply,
  onDismiss,
  onReopen,
  onClose,
  contractId,
  contractType,
}: AIAnalysisBubbleProps) {
  const bubbleRef = useRef<HTMLDivElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [chatInput, setChatInput] = useState("");
  const [suggestionFlash, setSuggestionFlash] = useState(false);
  const prevRevisionCountRef = useRef(0);

  // Reset state when the findings array changes (new anchor).
  const anchorId = findings[0]?.finding.anchorId;
  useEffect(() => {
    setCurrentIndex(0);
  }, [anchorId]);

  const { finding, key: fKey } = findings[currentIndex] ?? findings[0]!;
  const isApplied = appliedFindings.has(fKey);
  const isDismissed = dismissedFindings.has(fKey);
  const isResolved = isApplied || isDismissed;

  // ── Finding chat hook ──────────────────────────────────────────────────
  const chat = useFindingChat(
    contractId,
    finding,
    contractType,
    null,
    null,
  );

  // Reset chat when navigating to a different finding.
  const findingKey = fKey;
  useEffect(() => {
    chat.reset();
    setChatInput("");
    // Reset on finding change only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findingKey]);

  // Scroll to bottom of chat when new messages arrive.
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [chat.messages.length, chat.streamingText]);

  // ── Suggestion update cues (flash) ─────────────────────────────────────
  const revisionCount = chat.revisionHistory.length;
  useEffect(() => {
    if (revisionCount > prevRevisionCountRef.current && prevRevisionCountRef.current > 0) {
      setSuggestionFlash(true);
      const timer = setTimeout(() => setSuggestionFlash(false), 900);
      return () => clearTimeout(timer);
    }
    prevRevisionCountRef.current = revisionCount;
  }, [revisionCount]);

  // ── Derived state ──────────────────────────────────────────────────────
  const displayedSuggestion = chat.currentSuggestion ?? finding.suggestedLanguage;
  const hasDisplayedSuggestion = displayedSuggestion !== null;
  const hasCurrentLanguage = finding.currentLanguage !== null;
  const isDeleteFinding = finding.category === "delete";
  const isMissingFinding = finding.category === "missing";
  const isRevised = chat.revisionHistory.length > 1;
  const activeRevisionIndex = chat.revisionHistory.findIndex((r) => r.text === displayedSuggestion);
  const activeVersionNumber = activeRevisionIndex >= 0 ? activeRevisionIndex + 1 : chat.revisionHistory.length;

  const actionConfig = getActionConfig(
    finding.category,
    hasCurrentLanguage,
    hasDisplayedSuggestion,
  );
  const ActionIcon = ACTION_ICONS[actionConfig.icon];
  const hasLevel2 = checkLevel2Content(finding);

  // The text to show in the suggestion preview/expanded block.
  // For delete findings, this is the currentLanguage (text to remove).
  // For everything else, it's the displayedSuggestion.
  const previewText = isDeleteFinding ? finding.currentLanguage : displayedSuggestion;
  const hasPreview = previewText !== null;

  // Quote block styling: delete = red, suggested = green.
  const quoteStyle = isDeleteFinding
    ? { border: "border-l-[oklch(0.60_0.14_25)]", bg: "bg-[oklch(0.97_0.02_25)]" }
    : { border: "border-l-[oklch(0.55_0.15_145)]", bg: "bg-[oklch(0.97_0.02_145)]" };

  // ── Chat handlers ──────────────────────────────────────────────────────

  const handleSendMessage = useCallback(async () => {
    const trimmed = chatInput.trim();
    if (!trimmed || chat.status === "loading") return;
    setChatInput("");
    await chat.sendMessage(trimmed);
  }, [chatInput, chat]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSendMessage();
      }
    },
    [handleSendMessage],
  );

  // Apply uses the latest suggestion (including any chat refinements).
  const handleApply = useCallback(() => {
    if (displayedSuggestion && displayedSuggestion !== finding.suggestedLanguage) {
      const refinedFinding: ReviewFinding = {
        ...finding,
        suggestedLanguage: displayedSuggestion,
      };
      onApply(refinedFinding, fKey);
    } else {
      onApply(finding, fKey);
    }
  }, [finding, fKey, displayedSuggestion, onApply]);

  // ── Click outside to close ──────────────────────────────────────────────

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (bubbleRef.current?.contains(target)) return;
      if (target.closest(".clause-bar")) return;
      if (chat.status === "loading") return;
      onCloseRef.current();
    };

    const frame = requestAnimationFrame(() => {
      document.addEventListener("mousedown", handleMouseDown);
    });

    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("mousedown", handleMouseDown);
    };
  }, [chat.status]);

  // ── Navigation for multi-finding anchors ────────────────────────────────

  const handlePrev = useCallback(() => {
    setCurrentIndex((i) => Math.max(0, i - 1));
  }, []);

  const handleNext = useCallback(() => {
    setCurrentIndex((i) => Math.min(findings.length - 1, i + 1));
  }, [findings.length]);

  // ── Revision history dropdown ──────────────────────────────────────────

  const [showRevisions, setShowRevisions] = useState(false);

  const severityBorder = SEVERITY_TOP_BORDER[finding.severity];

  return (
    <div
      ref={bubbleRef}
      className="fixed z-50 flex items-center pointer-events-none"
      style={{
        top: `${position.canvasTop}px`,
        left: `${position.left}px`,
        bottom: 0,
        width: 340,
      }}
    >
    <div
      className={cn(
        "ai-analysis-bubble-enter w-full flex flex-col pointer-events-auto",
        "rounded-xl shadow-[0_1px_3px_rgba(120,100,80,0.08)]",
        "bg-[oklch(0.99_0.002_85_/_0.95)] backdrop-blur-xl",
        "border border-[var(--border-default)]",
        severityBorder,
      )}
      style={{
        maxHeight: `calc(100vh - ${position.canvasTop}px - 32px)`,
      }}
    >
      {/* ── Header ───────────────────────────────────────────────────────── */}
      <div className="shrink-0 px-4 pt-4 pb-3">
        {/* Top row: badge + category + dismiss + close */}
        <div className="flex items-center gap-2">
          <SeverityBadge severity={finding.severity} />
          <span className="text-[11px] font-medium text-[var(--text-quaternary)]">
            {CATEGORY_LABELS[finding.category]}
          </span>
          <div className="flex-1" />

          {/* Resolved badges */}
          {isApplied && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[oklch(0.45_0.15_145)]">
              <Check size={11} strokeWidth={2.5} />
              Applied
            </span>
          )}
          {isDismissed && (
            <span className="text-[11px] font-medium text-[var(--text-quaternary)]">
              Risk accepted
            </span>
          )}

          {/* Reopen — available on resolved findings */}
          {isResolved && (
            <button
              onClick={() => onReopen(fKey)}
              className="inline-flex items-center rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-[var(--border-subtle)] transition-colors"
            >
              Reopen
            </button>
          )}

          {/* Dismiss — always accessible from the header */}
          {!isResolved && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => onDismiss(fKey)}
                    className="inline-flex items-center rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground hover:bg-[var(--border-subtle)] transition-colors"
                  >
                    Accept risk
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={4} className="max-w-[200px]">
                  Marks this finding as reviewed. No changes will be made to the contract.
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}

          <button
            onClick={onClose}
            className="flex h-6 w-6 items-center justify-center rounded-md text-[var(--text-quaternary)] hover:text-foreground hover:bg-[var(--border-subtle)] transition-colors"
            aria-label="Close"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>

        {/* Clause name */}
        {finding.clause && (
          <p className="mt-2 text-[13px] font-medium text-foreground leading-snug">
            {finding.clause}
          </p>
        )}

        {/* Finding summary */}
        <p className="mt-1.5 text-[13px] text-muted-foreground leading-relaxed">
          {finding.finding}
        </p>

        {/* Multi-finding nav */}
        {findings.length > 1 && (
          <div className="mt-2 flex items-center gap-1">
            <button
              onClick={handlePrev}
              disabled={currentIndex === 0}
              className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-quaternary)] hover:text-foreground disabled:opacity-30 disabled:cursor-default transition-colors"
              aria-label="Previous finding"
            >
              <ChevronLeft size={12} strokeWidth={2.5} />
            </button>
            <span className="text-[11px] font-medium text-[var(--text-quaternary)] tabular-nums">
              {currentIndex + 1} of {findings.length}
            </span>
            <button
              onClick={handleNext}
              disabled={currentIndex === findings.length - 1}
              className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-quaternary)] hover:text-foreground disabled:opacity-30 disabled:cursor-default transition-colors"
              aria-label="Next finding"
            >
              <ChevronRight size={12} strokeWidth={2.5} />
            </button>
          </div>
        )}
      </div>

      {/* ── Scrollable content area ──────────────────────────────────────── */}
      <div className="flex-1 overflow-y-auto min-h-0 px-4 pb-1">

        {/* ── Suggestion / current language — fully visible, no toggle ──── */}
        {hasPreview && !isResolved && (
          <div className="border-t border-border pt-3 space-y-3">
            {/* Label + revision tag */}
            <div className="flex items-center gap-2">
              <p className="text-[11px] font-medium text-[var(--text-quaternary)]">
                {isDeleteFinding
                  ? "Text to remove"
                  : isMissingFinding
                    ? "Suggested clause"
                    : "Suggested language"}
              </p>
              {isRevised && (
                <div className="relative">
                  <button
                    onClick={() => setShowRevisions((v) => !v)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground hover:text-foreground transition-colors"
                  >
                    v{activeVersionNumber} of {chat.revisionHistory.length}
                    <ChevronDown size={10} strokeWidth={2.5} />
                  </button>
                  {showRevisions && (
                    <div className="absolute top-full left-0 mt-1 z-10 w-[200px] rounded-lg bg-white border border-border shadow-[0_1px_3px_rgba(120,100,80,0.08)] p-2 space-y-0.5">
                      {chat.revisionHistory.map((rev, i) => (
                        <button
                          key={i}
                          onClick={() => {
                            chat.restoreRevision(i);
                            setShowRevisions(false);
                          }}
                          className={cn(
                            "w-full text-left rounded-md px-2 py-1.5 text-[12px] leading-snug transition-colors",
                            displayedSuggestion === rev.text
                              ? "bg-[var(--border-subtle)] text-foreground font-medium"
                              : "text-muted-foreground hover:bg-[var(--border-subtle)] hover:text-foreground",
                          )}
                        >
                          {rev.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Full quote block — no truncation */}
            <div
              className={cn(
                "border-l-2 pl-3 py-2 rounded-r-md text-[13px] text-muted-foreground leading-relaxed",
                quoteStyle.border,
                quoteStyle.bg,
                suggestionFlash && "suggestion-flash",
              )}
            >
              &ldquo;{previewText}&rdquo;
            </div>

            {/* Apply action — directly after the quote */}
            {actionConfig.hasAction && (
              <ActionButton
                onClick={handleApply}
                variant="primary"
              >
                <ActionIcon size={10} strokeWidth={2.5} />
                {actionConfig.label}
              </ActionButton>
            )}
          </div>
        )}

        {/* ── Findings with no language text: show Apply directly ─────── */}
        {!hasPreview && !isResolved && actionConfig.hasAction && (
          <div className="border-t border-border pt-3">
            <ActionButton
              onClick={handleApply}
              variant="primary"
            >
              <ActionIcon size={10} strokeWidth={2.5} />
              {actionConfig.label}
            </ActionButton>
          </div>
        )}

        {/* ── Metadata — inline, no toggle ───────────────────────────────── */}
        {hasLevel2 && !isResolved && (
          <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap pt-3">
            {finding.negotiability !== undefined && (
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-medium text-[var(--text-quaternary)]">
                  Negotiability:
                </span>
                <NegotiabilityBadge level={finding.negotiability} />
              </div>
            )}

            {finding.customerData && (
              <span className="text-[11px] font-medium text-muted-foreground">
                Customer data
              </span>
            )}

            {finding.escalateTo.length > 0 && (
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-medium text-[var(--text-quaternary)]">
                  Escalate:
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

        {/* ── Chat thread ────────────────────────────────────────────────── */}
        {chat.messages.length > 0 && (
          <div className="pt-3 border-t border-border space-y-3">
            {chat.messages.map((msg) => (
              <div key={msg.id}>
                <p className="text-[11px] font-medium text-[var(--text-quaternary)] mb-0.5">
                  {msg.role === "user" ? "You" : "AI"}
                </p>
                <p className="text-[13px] text-muted-foreground leading-relaxed whitespace-pre-wrap">
                  {msg.content}
                </p>
                {msg.role === "assistant" && msg.rawContent && (() => {
                  try {
                    const parsed = JSON.parse(msg.rawContent);
                    if (parsed.suggestion) return (
                      <p className="mt-1.5 text-center text-[11px] font-medium text-[oklch(0.45_0.12_145)]">
                        Suggested language updated
                      </p>
                    );
                  } catch { /* ignore */ }
                  return null;
                })()}
              </div>
            ))}

            {/* Streaming indicator */}
            {chat.status === "loading" && (() => {
              const raw = "{" + chat.streamingText;
              const msgMatch = raw.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/);
              const preview = msgMatch?.[1]?.replace(/\\n/g, "\n").replace(/\\"/g, '"')
                ?? (chat.streamingText ? "..." : null);

              if (!preview) return (
                <div className="flex items-center gap-1.5 text-[var(--text-quaternary)]">
                  <Loader2 size={12} className="animate-spin" />
                  <span className="text-[11px] font-medium">Thinking...</span>
                </div>
              );

              return (
                <div>
                  <p className="text-[11px] font-medium text-[var(--text-quaternary)] mb-0.5">AI</p>
                  <p className="text-[13px] text-muted-foreground leading-relaxed whitespace-pre-wrap">
                    {preview}
                  </p>
                </div>
              );
            })()}

            {chat.status === "error" && chat.error && (
              <p className="text-[12px] text-[var(--color-coral)] leading-relaxed">
                {chat.error}
              </p>
            )}
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* ── Chat input (always visible at bottom) ──────────────────────── */}
      <div className="shrink-0 px-4 pb-4 pt-2">
        <div className="flex items-center gap-2 rounded-lg border border-border bg-white px-3 py-2">
          <input
            ref={inputRef}
            type="text"
            value={chatInput}
            onChange={(e) => setChatInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Ask anything..."
            className="flex-1 bg-transparent text-[13px] text-foreground placeholder:text-[var(--text-quaternary)] outline-none"
            disabled={isResolved || chat.status === "loading"}
          />
          <button
            onClick={handleSendMessage}
            className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-quaternary)] hover:text-foreground transition-colors disabled:opacity-30"
            aria-label="Send"
            disabled={!chatInput.trim() || isResolved || chat.status === "loading"}
          >
            <ArrowRight size={13} strokeWidth={2.5} />
          </button>
        </div>
      </div>
    </div>
    </div>
  );
}
