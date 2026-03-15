"use client";

/**
 * CardPrimitives — shared building blocks for panel cards.
 *
 * Extracted from AnnotationCard patterns. These primitives provide consistent
 * card shells, expand/collapse toggles, and action button rows that both
 * AnnotationCard and ReviewFindingCard can use.
 *
 * DESIGN.md compliance:
 *   - Three text color levels only (foreground / muted-foreground / foreground/30)
 *   - Inter (font-sans) for all UI text
 *   - No card-within-card — cards float on panel background
 *   - border-border for dividers
 */

import { useState, useRef, useEffect } from "react";
import { ChevronDown, ChevronUp, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";

// ─── Card Shell ─────────────────────────────────────────────────────────────────

interface CardShellProps {
  children: React.ReactNode;
  isActive?: boolean;
  isDismissing?: boolean;
  accentColor?: string;
  onClick?: () => void;
  className?: string;
  "data-anchor-id"?: string;
}

/**
 * CardShell — container with hover state, active accent bar, and dismiss animation.
 *
 * Active state: white background, subtle shadow, colored left accent bar.
 * Hover state: subtle background tint.
 * Dismiss: plays annotation-card-dismiss animation.
 */
export function CardShell({
  children,
  isActive = false,
  isDismissing = false,
  accentColor,
  onClick,
  className,
  "data-anchor-id": dataAnchorId,
}: CardShellProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (isActive && cardRef.current) {
      cardRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [isActive]);

  return (
    <div
      ref={cardRef}
      data-anchor-id={dataAnchorId}
      onClick={onClick}
      className={cn(
        "group relative px-6 py-5 transition-all duration-200 rounded-lg mx-1",
        onClick && "cursor-pointer",
        isActive
          ? "bg-white shadow-[0_1px_4px_rgba(120,100,80,0.08)]"
          : "hover:bg-[var(--background)]",
        isDismissing && "annotation-card-dismiss",
        className,
      )}
    >
      {/* Left accent bar */}
      <div
        className={cn(
          "absolute left-0 top-4 bottom-4 w-[3px] rounded-r-full transition-all duration-200",
          isActive && accentColor ? accentColor : "bg-transparent",
        )}
      />
      {children}
    </div>
  );
}

// ─── Expand/Collapse Toggle ─────────────────────────────────────────────────────

interface ExpandToggleProps {
  expanded: boolean;
  onToggle: () => void;
  className?: string;
}

/**
 * ExpandToggle — small chevron button for expand/collapse.
 */
export function ExpandToggle({ expanded, onToggle, className }: ExpandToggleProps) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-label={expanded ? "Collapse" : "Expand"}
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground",
        "hover:bg-[var(--background)] hover:text-foreground transition-colors duration-150",
        className,
      )}
    >
      {expanded ? (
        <ChevronUp size={14} strokeWidth={2.5} />
      ) : (
        <ChevronDown size={14} strokeWidth={2.5} />
      )}
    </button>
  );
}

// ─── Go-To Button ───────────────────────────────────────────────────────────────

interface GoToButtonProps {
  onClick: () => void;
  className?: string;
}

/**
 * GoToButton — "Go to" navigation button with external link icon.
 */
export function GoToButton({ onClick, className }: GoToButtonProps) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium",
        "text-muted-foreground hover:text-foreground hover:bg-[var(--background)] transition-colors duration-150",
        className,
      )}
    >
      Go to
      <ExternalLink size={10} strokeWidth={2.5} />
    </button>
  );
}

// ─── Action Button ──────────────────────────────────────────────────────────────

interface ActionButtonProps {
  children: React.ReactNode;
  onClick: () => void;
  variant?: "primary" | "ghost" | "muted";
  disabled?: boolean;
  className?: string;
}

/**
 * ActionButton — small action button for card footers (Apply fix, Dismiss, etc.).
 */
export function ActionButton({
  children,
  onClick,
  variant = "ghost",
  disabled = false,
  className,
}: ActionButtonProps) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={disabled}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all duration-150",
        variant === "primary" &&
          "bg-primary text-primary-foreground hover:bg-primary/90",
        variant === "ghost" &&
          "text-muted-foreground hover:text-foreground hover:bg-white",
        variant === "muted" &&
          "text-[var(--text-quaternary)] cursor-default",
        disabled && "opacity-50 pointer-events-none",
        className,
      )}
    >
      {children}
    </button>
  );
}

// ─── Severity Badge ─────────────────────────────────────────────────────────────

type Severity = "critical" | "notable" | "informational";

interface SeverityBadgeProps {
  severity: Severity;
  className?: string;
}

const SEVERITY_STYLES: Record<Severity, { bg: string; text: string; label: string }> = {
  critical: {
    bg: "bg-[var(--color-coral-light)]",
    text: "text-[var(--severity-critical)]",
    label: "Critical",
  },
  notable: {
    bg: "bg-[var(--color-gold-light)]",
    text: "text-[var(--severity-notable)]",
    label: "Notable",
  },
  informational: {
    bg: "bg-[oklch(0.96_0.01_0)]",
    text: "text-[var(--text-quaternary)]",
    label: "Info",
  },
};

/**
 * SeverityBadge — colored pill showing finding severity level.
 */
export function SeverityBadge({ severity, className }: SeverityBadgeProps) {
  const style = SEVERITY_STYLES[severity];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        style.bg,
        style.text,
        className,
      )}
    >
      {style.label}
    </span>
  );
}

// ─── Negotiability Badge ────────────────────────────────────────────────────────

type NegotiabilityLevel = "high" | "medium" | "low" | "none";

interface NegotiabilityBadgeProps {
  level: NegotiabilityLevel;
  className?: string;
}

const NEGOTIABILITY_STYLES: Record<NegotiabilityLevel, { text: string; label: string }> = {
  high: { text: "text-[oklch(0.45_0.15_145)]", label: "Highly negotiable" },
  medium: { text: "text-[oklch(0.45_0.12_70)]", label: "Negotiable" },
  low: { text: "text-[oklch(0.50_0.18_25)]", label: "Hard to negotiate" },
  none: { text: "text-[var(--text-quaternary)]", label: "Non-negotiable" },
};

/**
 * NegotiabilityBadge — text label showing how negotiable a finding is.
 */
export function NegotiabilityBadge({ level, className }: NegotiabilityBadgeProps) {
  const style = NEGOTIABILITY_STYLES[level];
  return (
    <span className={cn("text-[11px] font-medium", style.text, className)}>
      {style.label}
    </span>
  );
}

// ─── Quoted Language Block ──────────────────────────────────────────────────────

interface QuotedLanguageProps {
  label: string;
  text: string;
  /** "current" = red-tinted (existing text), "suggested" = green-tinted (proposed) */
  variant: "current" | "suggested" | "fallback";
  className?: string;
}

const QUOTE_STYLES: Record<QuotedLanguageProps["variant"], { border: string; bg: string }> = {
  current: {
    border: "border-l-[oklch(0.60_0.14_25)]",
    bg: "bg-[oklch(0.97_0.02_25)]",
  },
  suggested: {
    border: "border-l-[oklch(0.55_0.15_145)]",
    bg: "bg-[oklch(0.97_0.02_145)]",
  },
  fallback: {
    border: "border-l-[oklch(0.60_0.10_70)]",
    bg: "bg-[oklch(0.97_0.01_70)]",
  },
};

/**
 * QuotedLanguage — styled quote block for current/suggested/fallback language.
 */
export function QuotedLanguage({ label, text, variant, className }: QuotedLanguageProps) {
  const style = QUOTE_STYLES[variant];
  return (
    <div className={cn("mt-2.5", className)}>
      <p className="text-[11px] font-medium text-[var(--text-quaternary)] mb-1.5">{label}</p>
      <div
        className={cn(
          "border-l-2 pl-4 py-2 rounded-r-md text-[13px] text-muted-foreground leading-relaxed",
          style.border,
          style.bg,
        )}
      >
        &ldquo;{text}&rdquo;
      </div>
    </div>
  );
}
