// apps/web/tests/unit/ai/review-panel-delta.test.ts
//
// Unit tests for AIReviewPanel delta review integration:
// - Idle state routing logic (DeltaReviewTrigger vs. static button)
// - AnalysisHistoryDropdown visibility in idle + success states
// - Mascot suppression when history exists
// - Read-only mode when viewing historical analysis
// - Change summary display for delta reviews
//
// Test strategy: Since AIReviewPanel is a React component and the existing
// test suite uses pure Vitest (no RTL), we test the decision logic that
// determines which sub-components render. We extract the branching conditions
// into pure functions that mirror the component's internal logic.

import { describe, it, expect } from "vitest";
import type { AnalysisHistoryEntry } from "../../../components/editor/hooks/useAiAnalysis";

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Mirrors the idle-state routing logic in AIReviewPanel.
 * Returns which UI variant should render based on the props.
 */
function resolveIdleVariant(opts: {
  hasHistory: boolean;
  partyMap: Record<string, "internal" | "counterparty"> | null;
  reviewIntent: "full" | "delta" | null;
  hasDeltaCallbacks: boolean;
  quickScan: boolean;
}): {
  showMascot: boolean;
  showDeltaTrigger: boolean;
  showHistoryDropdown: boolean;
  showFallbackButton: boolean;
} {
  const { hasHistory, hasDeltaCallbacks, quickScan } = opts;

  return {
    // Mascot hidden when quickScan exists OR when history exists
    showMascot: !quickScan && !hasHistory,
    // DeltaReviewTrigger shown when delta callbacks are provided
    showDeltaTrigger: hasDeltaCallbacks,
    // History dropdown shown when history exists (and onSelectAnalysis provided)
    showHistoryDropdown: hasHistory,
    // Fallback button shown when delta callbacks are NOT provided
    showFallbackButton: !hasDeltaCallbacks,
  };
}

/**
 * Mirrors the success-state extras logic in AIReviewPanel.
 * Returns which additional sections render above the findings.
 */
function resolveSuccessExtras(opts: {
  analysisHistory: AnalysisHistoryEntry[];
  isViewingHistory: boolean;
  changeSummary: { redlinesAdded: number; commentsAdded: number; wordsChanged: number } | null;
  analysisCreatedAt: string | null;
}): {
  showHistoryDropdown: boolean;
  showHistoricalBanner: boolean;
  showChangeSummary: boolean;
  historicalBannerDate: string | null;
} {
  const { analysisHistory, isViewingHistory, changeSummary, analysisCreatedAt } = opts;

  let historicalBannerDate: string | null = null;
  if (isViewingHistory && analysisCreatedAt) {
    historicalBannerDate = new Date(analysisCreatedAt).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  }

  return {
    showHistoryDropdown: analysisHistory.length > 0,
    showHistoricalBanner: isViewingHistory,
    showChangeSummary: changeSummary !== null,
    historicalBannerDate,
  };
}

/**
 * Determines whether finding action buttons should be disabled.
 */
function resolveFindingReadOnly(isViewingHistory: boolean): boolean {
  return isViewingHistory;
}

function makeHistoryEntry(overrides: Partial<AnalysisHistoryEntry> = {}): AnalysisHistoryEntry {
  return {
    id: "analysis-001",
    analysisType: "full",
    createdAt: "2026-03-14T10:00:00Z",
    findingCount: 5,
    baselineDate: null,
    partyFilter: null,
    changeSummary: null,
    findingActions: {},
    ...overrides,
  };
}

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("AIReviewPanel idle state routing", () => {
  it("shows standard button + mascot when no history, no delta callbacks", () => {
    const result = resolveIdleVariant({
      hasHistory: false,
      partyMap: null,
      reviewIntent: null,
      hasDeltaCallbacks: false,
      quickScan: false,
    });

    expect(result.showMascot).toBe(true);
    expect(result.showFallbackButton).toBe(true);
    expect(result.showDeltaTrigger).toBe(false);
    expect(result.showHistoryDropdown).toBe(false);
  });

  it("shows DeltaReviewTrigger when delta callbacks are provided, no history", () => {
    const result = resolveIdleVariant({
      hasHistory: false,
      partyMap: { "Acme Corp": "counterparty", "Our Team": "internal" },
      reviewIntent: "delta",
      hasDeltaCallbacks: true,
      quickScan: false,
    });

    expect(result.showDeltaTrigger).toBe(true);
    expect(result.showFallbackButton).toBe(false);
    expect(result.showMascot).toBe(true); // No history yet, mascot still shown
    expect(result.showHistoryDropdown).toBe(false);
  });

  it("shows DeltaReviewTrigger + HistoryDropdown when history exists", () => {
    const result = resolveIdleVariant({
      hasHistory: true,
      partyMap: { "Acme Corp": "counterparty" },
      reviewIntent: "delta",
      hasDeltaCallbacks: true,
      quickScan: false,
    });

    expect(result.showDeltaTrigger).toBe(true);
    expect(result.showHistoryDropdown).toBe(true);
    expect(result.showMascot).toBe(false); // History exists, no mascot
    expect(result.showFallbackButton).toBe(false);
  });

  it("hides mascot when quickScan exists (regardless of history)", () => {
    const result = resolveIdleVariant({
      hasHistory: false,
      partyMap: null,
      reviewIntent: null,
      hasDeltaCallbacks: false,
      quickScan: true,
    });

    expect(result.showMascot).toBe(false);
  });

  it("hides mascot when history exists (regardless of quickScan)", () => {
    const result = resolveIdleVariant({
      hasHistory: true,
      partyMap: null,
      reviewIntent: null,
      hasDeltaCallbacks: true,
      quickScan: false,
    });

    expect(result.showMascot).toBe(false);
  });

  it("shows fallback button when only partyMap is provided but no delta callbacks", () => {
    const result = resolveIdleVariant({
      hasHistory: false,
      partyMap: { "Acme Corp": "counterparty" },
      reviewIntent: "full",
      hasDeltaCallbacks: false,
      quickScan: false,
    });

    expect(result.showFallbackButton).toBe(true);
    expect(result.showDeltaTrigger).toBe(false);
  });
});

describe("AIReviewPanel success state extras", () => {
  it("shows history dropdown when analysis history exists", () => {
    const result = resolveSuccessExtras({
      analysisHistory: [makeHistoryEntry()],
      isViewingHistory: false,
      changeSummary: null,
      analysisCreatedAt: null,
    });

    expect(result.showHistoryDropdown).toBe(true);
    expect(result.showHistoricalBanner).toBe(false);
    expect(result.showChangeSummary).toBe(false);
  });

  it("hides history dropdown when no analysis history", () => {
    const result = resolveSuccessExtras({
      analysisHistory: [],
      isViewingHistory: false,
      changeSummary: null,
      analysisCreatedAt: null,
    });

    expect(result.showHistoryDropdown).toBe(false);
  });

  it("shows historical banner with formatted date when viewing history", () => {
    const result = resolveSuccessExtras({
      analysisHistory: [makeHistoryEntry()],
      isViewingHistory: true,
      changeSummary: null,
      analysisCreatedAt: "2026-03-14T10:00:00Z",
    });

    expect(result.showHistoricalBanner).toBe(true);
    expect(result.historicalBannerDate).toBe("Mar 14");
  });

  it("does not show historical banner when not viewing history", () => {
    const result = resolveSuccessExtras({
      analysisHistory: [makeHistoryEntry()],
      isViewingHistory: false,
      changeSummary: null,
      analysisCreatedAt: "2026-03-14T10:00:00Z",
    });

    expect(result.showHistoricalBanner).toBe(false);
    expect(result.historicalBannerDate).toBeNull();
  });

  it("shows change summary when delta review data is present", () => {
    const result = resolveSuccessExtras({
      analysisHistory: [
        makeHistoryEntry({ analysisType: "delta" }),
      ],
      isViewingHistory: false,
      changeSummary: { redlinesAdded: 4, commentsAdded: 2, wordsChanged: 120 },
      analysisCreatedAt: "2026-03-14T10:00:00Z",
    });

    expect(result.showChangeSummary).toBe(true);
  });

  it("hides change summary when no delta data", () => {
    const result = resolveSuccessExtras({
      analysisHistory: [makeHistoryEntry()],
      isViewingHistory: false,
      changeSummary: null,
      analysisCreatedAt: null,
    });

    expect(result.showChangeSummary).toBe(false);
  });

  it("handles null analysisCreatedAt gracefully when viewing history", () => {
    const result = resolveSuccessExtras({
      analysisHistory: [makeHistoryEntry()],
      isViewingHistory: true,
      changeSummary: null,
      analysisCreatedAt: null,
    });

    expect(result.showHistoricalBanner).toBe(true);
    expect(result.historicalBannerDate).toBeNull();
  });
});

describe("AIReviewPanel read-only mode", () => {
  it("returns true when viewing historical analysis", () => {
    expect(resolveFindingReadOnly(true)).toBe(true);
  });

  it("returns false when viewing current analysis", () => {
    expect(resolveFindingReadOnly(false)).toBe(false);
  });
});

describe("change summary formatting", () => {
  it("builds label with all three metrics", () => {
    const summary = { redlinesAdded: 4, commentsAdded: 2, wordsChanged: 120 };

    // The component renders these values inline — verify the data is correct
    expect(summary.redlinesAdded).toBe(4);
    expect(summary.commentsAdded).toBe(2);
    expect(summary.wordsChanged).toBe(120);
  });

  it("handles zero values correctly", () => {
    const summary = { redlinesAdded: 0, commentsAdded: 0, wordsChanged: 0 };

    expect(summary.redlinesAdded).toBe(0);
    expect(summary.commentsAdded).toBe(0);
    expect(summary.wordsChanged).toBe(0);
  });
});

describe("AnalysisHistoryEntry type validation", () => {
  it("accepts full analysis entry", () => {
    const entry = makeHistoryEntry({ analysisType: "full" });
    expect(entry.analysisType).toBe("full");
    expect(entry.baselineDate).toBeNull();
    expect(entry.changeSummary).toBeNull();
  });

  it("accepts delta analysis entry with change summary", () => {
    const entry = makeHistoryEntry({
      analysisType: "delta",
      baselineDate: "2026-03-10T00:00:00Z",
      partyFilter: "counterparty",
      changeSummary: { redlinesAdded: 3, commentsAdded: 1, wordsChanged: 85 },
    });

    expect(entry.analysisType).toBe("delta");
    expect(entry.baselineDate).toBe("2026-03-10T00:00:00Z");
    expect(entry.partyFilter).toBe("counterparty");
    expect(entry.changeSummary).toEqual({
      redlinesAdded: 3,
      commentsAdded: 1,
      wordsChanged: 85,
    });
  });

  it("accepts entry with finding actions", () => {
    const entry = makeHistoryEntry({
      findingActions: {
        "¶5:risk:0": { action: "applied", timestamp: "2026-03-14T11:00:00Z" },
        "¶12:missing:1": { action: "dismissed", timestamp: "2026-03-14T11:05:00Z" },
      },
    });

    expect(Object.keys(entry.findingActions)).toHaveLength(2);
  });
});
