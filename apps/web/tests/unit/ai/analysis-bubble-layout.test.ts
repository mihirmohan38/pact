// apps/web/tests/unit/ai/analysis-bubble-layout.test.ts
//
// Unit tests for AIAnalysisBubble layout helpers.
//
// Tests the pure-function logic extracted from the bubble component:
//   - getActionConfig: action button label/icon/availability per finding category
//   - getSuggestionToggleLabel: disclosure toggle text per category
//   - hasExpandableContent: whether the finding has language blocks to expand
//   - hasLevel2Content: whether the "More context" section has anything to show
//
// These functions drive the restructured bubble layout:
//   Header → Combined summary → Actions → [Expandable: suggested language → more context] → Chat

import { describe, it, expect } from "vitest";
import {
  getActionConfig,
  getSuggestionToggleLabel,
  hasExpandableContent,
  hasLevel2Content,
} from "../../../components/editor/ai-bubble-layout";
import type { ReviewFinding } from "../../../components/editor/hooks/useAiAnalysis";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeFinding(overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    anchorId: "anchor-001",
    clause: "Indemnification",
    severity: "notable",
    category: "risk",
    finding: "The indemnification clause is uncapped.",
    rationale: "An uncapped indemnification exposes the company to unlimited liability.",
    negotiability: "high",
    customerData: false,
    escalateTo: [],
    currentLanguage: "Each party shall indemnify...",
    suggestedLanguage: "Each party shall indemnify, subject to a cap of...",
    insertAfter: null,
    linkedMarkId: null,
    ...overrides,
  };
}

// ─── getActionConfig ─────────────────────────────────────────────────────────

describe("getActionConfig", () => {
  // ── Standard categories (risk, one_sided, vague, consistency) ────────────

  it("returns 'Apply fix' with sparkles icon for risk findings with suggestedLanguage", () => {
    const config = getActionConfig("risk", true, true);
    expect(config.label).toBe("Apply fix");
    expect(config.icon).toBe("sparkles");
    expect(config.hasAction).toBe(true);
  });

  it("returns 'Apply fix' for one_sided category", () => {
    const config = getActionConfig("one_sided", true, true);
    expect(config.label).toBe("Apply fix");
    expect(config.icon).toBe("sparkles");
    expect(config.hasAction).toBe(true);
  });

  it("returns 'Apply fix' for vague category", () => {
    const config = getActionConfig("vague", true, true);
    expect(config.label).toBe("Apply fix");
    expect(config.hasAction).toBe(true);
  });

  it("returns 'Apply fix' for consistency category", () => {
    const config = getActionConfig("consistency", false, true);
    expect(config.label).toBe("Apply fix");
    expect(config.hasAction).toBe(true);
  });

  it("has no action when suggestedLanguage is missing for standard categories", () => {
    const config = getActionConfig("risk", true, false);
    expect(config.hasAction).toBe(false);
    // Label still set (for potential future use), but hasAction is false
    expect(config.label).toBe("Apply fix");
  });

  // ── Delete category ─────────────────────────────────────────────────────

  it("returns 'Remove clause' with trash icon for delete findings", () => {
    const config = getActionConfig("delete", true, false);
    expect(config.label).toBe("Remove clause");
    expect(config.icon).toBe("trash");
    expect(config.hasAction).toBe(true);
  });

  it("has no action for delete findings without currentLanguage", () => {
    const config = getActionConfig("delete", false, false);
    expect(config.hasAction).toBe(false);
  });

  it("delete action depends on currentLanguage, not suggestedLanguage", () => {
    // Has suggested but no current — still no action for delete
    const noAction = getActionConfig("delete", false, true);
    expect(noAction.hasAction).toBe(false);

    // Has current but no suggested — has action for delete
    const hasAction = getActionConfig("delete", true, false);
    expect(hasAction.hasAction).toBe(true);
  });

  // ── Missing clause category ──────────────────────────────────────────────

  it("returns 'Insert clause' with plus icon for missing findings", () => {
    const config = getActionConfig("missing", false, true);
    expect(config.label).toBe("Insert clause");
    expect(config.icon).toBe("plus");
    expect(config.hasAction).toBe(true);
  });

  it("has no action for missing findings without suggestedLanguage", () => {
    const config = getActionConfig("missing", false, false);
    expect(config.hasAction).toBe(false);
  });
});

// ─── getSuggestionToggleLabel ────────────────────────────────────────────────

describe("getSuggestionToggleLabel", () => {
  it("returns 'View suggested clause' for missing category", () => {
    expect(getSuggestionToggleLabel("missing")).toBe("View suggested clause");
  });

  it("returns 'View text to remove' for delete category", () => {
    expect(getSuggestionToggleLabel("delete")).toBe("View text to remove");
  });

  it("returns 'View suggested language' for standard categories", () => {
    expect(getSuggestionToggleLabel("risk")).toBe("View suggested language");
    expect(getSuggestionToggleLabel("one_sided")).toBe("View suggested language");
    expect(getSuggestionToggleLabel("vague")).toBe("View suggested language");
    expect(getSuggestionToggleLabel("consistency")).toBe("View suggested language");
  });
});

// ─── hasExpandableContent ────────────────────────────────────────────────────

describe("hasExpandableContent", () => {
  it("returns true when finding has suggestedLanguage", () => {
    const f = makeFinding({ suggestedLanguage: "New text", currentLanguage: null });
    expect(hasExpandableContent(f)).toBe(true);
  });

  it("returns true when finding has currentLanguage (for delete)", () => {
    const f = makeFinding({ suggestedLanguage: null, currentLanguage: "Old text" });
    expect(hasExpandableContent(f)).toBe(true);
  });

  it("returns true when finding has both", () => {
    const f = makeFinding({ suggestedLanguage: "New", currentLanguage: "Old" });
    expect(hasExpandableContent(f)).toBe(true);
  });

  it("returns false when finding has neither language nor level2 content", () => {
    const f = makeFinding({
      suggestedLanguage: null,
      currentLanguage: null,
      negotiability: undefined as any,
      escalateTo: [],
      customerData: false,
    });
    expect(hasExpandableContent(f)).toBe(false);
  });

  it("returns true when finding has level2 content even without language", () => {
    const f = makeFinding({
      suggestedLanguage: null,
      currentLanguage: null,
      escalateTo: ["legal"],
    });
    expect(hasExpandableContent(f)).toBe(true);
  });

  it("returns true for customerData flag even without language", () => {
    const f = makeFinding({
      suggestedLanguage: null,
      currentLanguage: null,
      customerData: true,
    });
    expect(hasExpandableContent(f)).toBe(true);
  });
});

// ─── hasLevel2Content ────────────────────────────────────────────────────────

describe("hasLevel2Content", () => {
  it("returns true when negotiability is defined", () => {
    const f = makeFinding({ negotiability: "high" });
    expect(hasLevel2Content(f)).toBe(true);
  });

  it("returns true when escalateTo has entries", () => {
    const f = makeFinding({ escalateTo: ["legal", "compliance"] });
    expect(hasLevel2Content(f)).toBe(true);
  });

  it("returns true when customerData is true", () => {
    const f = makeFinding({ customerData: true });
    expect(hasLevel2Content(f)).toBe(true);
  });

  it("returns true when multiple level2 fields are present", () => {
    const f = makeFinding({
      negotiability: "medium",
      escalateTo: ["privacy"],
      customerData: true,
    });
    expect(hasLevel2Content(f)).toBe(true);
  });

  it("returns false when no level2 fields are present", () => {
    const f = makeFinding({
      negotiability: undefined as any,
      escalateTo: [],
      customerData: false,
    });
    expect(hasLevel2Content(f)).toBe(false);
  });

  it("returns false when escalateTo is empty array and no other level2 fields", () => {
    const f = makeFinding({
      negotiability: undefined as any,
      escalateTo: [],
      customerData: false,
    });
    expect(hasLevel2Content(f)).toBe(false);
  });
});

// ─── Category-specific rendering edge cases ──────────────────────────────────

describe("category-specific edge cases", () => {
  it("delete finding: expandable content comes from currentLanguage, not suggested", () => {
    const deleteFinding = makeFinding({
      category: "delete",
      currentLanguage: "Text to remove",
      suggestedLanguage: null,
    });
    expect(hasExpandableContent(deleteFinding)).toBe(true);
    const action = getActionConfig("delete", true, false);
    expect(action.hasAction).toBe(true);
    expect(action.label).toBe("Remove clause");
  });

  it("missing finding: expandable content comes from suggestedLanguage", () => {
    const missingFinding = makeFinding({
      category: "missing",
      currentLanguage: null,
      suggestedLanguage: "New clause to add",
    });
    expect(hasExpandableContent(missingFinding)).toBe(true);
    const action = getActionConfig("missing", false, true);
    expect(action.hasAction).toBe(true);
    expect(action.label).toBe("Insert clause");
  });

  it("risk finding with no suggested language: no action, still may have expandable content from level2", () => {
    const riskNoSuggestion = makeFinding({
      category: "risk",
      suggestedLanguage: null,
      currentLanguage: null,
      escalateTo: ["legal"],
    });
    const action = getActionConfig("risk", false, false);
    expect(action.hasAction).toBe(false);
    // But level2 content still makes it expandable
    expect(hasExpandableContent(riskNoSuggestion)).toBe(true);
  });

  it("informational finding with no expandable content at all", () => {
    const infoFinding = makeFinding({
      severity: "informational",
      category: "consistency",
      suggestedLanguage: null,
      currentLanguage: null,
      negotiability: undefined as any,
      escalateTo: [],
      customerData: false,
    });
    expect(hasExpandableContent(infoFinding)).toBe(false);
    expect(hasLevel2Content(infoFinding)).toBe(false);
  });

  it("all 6 categories produce valid action configs", () => {
    const categories: ReviewFinding["category"][] = [
      "risk", "one_sided", "missing", "vague", "consistency", "delete",
    ];
    for (const cat of categories) {
      const config = getActionConfig(cat, true, true);
      expect(config.label).toBeTruthy();
      expect(["sparkles", "trash", "plus"]).toContain(config.icon);
      expect(typeof config.hasAction).toBe("boolean");
    }
  });

  it("all 6 categories produce valid suggestion toggle labels", () => {
    const categories: ReviewFinding["category"][] = [
      "risk", "one_sided", "missing", "vague", "consistency", "delete",
    ];
    for (const cat of categories) {
      const label = getSuggestionToggleLabel(cat);
      expect(label).toBeTruthy();
      expect(label.startsWith("View ")).toBe(true);
    }
  });
});
