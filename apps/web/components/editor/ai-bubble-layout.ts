/**
 * ai-bubble-layout — pure display-logic helpers for AIAnalysisBubble.
 *
 * Extracted so the layout decisions (action labels, disclosure behavior,
 * expandability) are unit-testable without rendering React components.
 *
 * Used by AIAnalysisBubble.tsx and tested in tests/unit/ai/analysis-bubble-layout.test.ts.
 */

import type { ReviewFinding } from "./hooks/useAiAnalysis";

// ─── Action button config ────────────────────────────────────────────────────

export interface ActionConfig {
  /** Button label: "Apply fix" | "Remove clause" | "Insert clause" */
  label: string;
  /** Icon key: "sparkles" | "trash" | "plus" */
  icon: "sparkles" | "trash" | "plus";
  /** Whether the primary action button should be enabled/shown */
  hasAction: boolean;
}

/**
 * Determine the action button label, icon, and availability for a finding.
 *
 * - delete findings: "Remove clause" + trash icon, requires currentLanguage
 * - missing findings: "Insert clause" + plus icon, requires suggestedLanguage
 * - all others: "Apply fix" + sparkles icon, requires suggestedLanguage
 */
export function getActionConfig(
  category: ReviewFinding["category"],
  hasCurrentLanguage: boolean,
  hasSuggestedLanguage: boolean,
): ActionConfig {
  if (category === "delete") {
    return {
      label: "Remove clause",
      icon: "trash",
      hasAction: hasCurrentLanguage,
    };
  }

  if (category === "missing") {
    return {
      label: "Insert clause",
      icon: "plus",
      hasAction: hasSuggestedLanguage,
    };
  }

  return {
    label: "Apply fix",
    icon: "sparkles",
    hasAction: hasSuggestedLanguage,
  };
}

// ─── Suggestion toggle label ─────────────────────────────────────────────────

/**
 * Label for the disclosure toggle that reveals the language block.
 *
 * - delete: "View text to remove" (shows currentLanguage)
 * - missing: "View suggested clause" (shows suggestedLanguage)
 * - all others: "View suggested language"
 */
export function getSuggestionToggleLabel(
  category: ReviewFinding["category"],
): string {
  if (category === "delete") return "View text to remove";
  if (category === "missing") return "View suggested clause";
  return "View suggested language";
}

// ─── Expandability checks ────────────────────────────────────────────────────

/**
 * Whether the finding has any content worth putting behind a disclosure toggle.
 * True if it has language blocks (current or suggested) OR level-2 metadata.
 */
export function hasExpandableContent(finding: ReviewFinding): boolean {
  return (
    finding.suggestedLanguage !== null ||
    finding.currentLanguage !== null ||
    hasLevel2Content(finding)
  );
}

/**
 * Whether the "More context" section has any content to show.
 * True if negotiability, escalation tags, or customer data flag is present.
 */
export function hasLevel2Content(finding: ReviewFinding): boolean {
  return (
    finding.negotiability !== undefined ||
    finding.escalateTo.length > 0 ||
    finding.customerData === true
  );
}
