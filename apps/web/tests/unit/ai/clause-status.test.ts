/**
 * Tests for clause-status.ts — pure functions that compute left-margin
 * clause indicator status from AI review findings.
 */

import { describe, it, expect } from "vitest";
import {
  computeClauseStatuses,
  isClauseLevelAnchor,
  type ClauseStatus,
} from "@/lib/ai/clause-status";
import type { AnchorMap, ReviewFinding } from "@/components/editor/hooks/useAiAnalysis";

// ─── Test helpers ───────────────────────────────────────────────────────────────

function makeFinding(overrides: Partial<ReviewFinding> & { anchorId: string }): ReviewFinding {
  return {
    clause: "Test Clause",
    severity: "notable",
    category: "risk",
    finding: "Test finding text",
    rationale: "Test rationale",
    negotiability: "medium",
    customerData: false,
    escalateTo: [],
    currentLanguage: "current text",
    suggestedLanguage: "suggested text",
    insertAfter: null,
    linkedMarkId: null,
    ...overrides,
  };
}

function findingKeyFn(f: { anchorId: string; category: string }, i: number): string {
  return `${f.anchorId}:${f.category}:${i}`;
}

// ─── isClauseLevelAnchor ────────────────────────────────────────────────────────

describe("isClauseLevelAnchor", () => {
  it("returns true for heading anchors", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
    };
    expect(isClauseLevelAnchor("¶1", anchorMap)).toBe(true);
  });

  it("returns true for first paragraph before any heading", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "paragraph", textOffset: 0 },
      "¶2": { path: [0, 1], nodeType: "heading", textOffset: 0 },
    };
    expect(isClauseLevelAnchor("¶1", anchorMap)).toBe(true);
  });

  it("returns false for paragraph after a heading", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
      "¶2": { path: [0, 1], nodeType: "paragraph", textOffset: 0 },
    };
    expect(isClauseLevelAnchor("¶2", anchorMap)).toBe(false);
  });

  it("returns false for mid-section paragraph", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
      "¶2": { path: [0, 1], nodeType: "paragraph", textOffset: 0 },
      "¶3": { path: [0, 2], nodeType: "paragraph", textOffset: 0 },
    };
    expect(isClauseLevelAnchor("¶3", anchorMap)).toBe(false);
  });

  it("returns false for anchor not in map", () => {
    const anchorMap: AnchorMap = {};
    expect(isClauseLevelAnchor("¶99", anchorMap)).toBe(false);
  });

  it("returns true for multiple paragraphs with no heading before them", () => {
    // Document starts with paragraphs, no headings at all
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "paragraph", textOffset: 0 },
      "¶2": { path: [0, 1], nodeType: "paragraph", textOffset: 0 },
    };
    // First paragraph is clause-level (no heading before it)
    expect(isClauseLevelAnchor("¶1", anchorMap)).toBe(true);
    // Second paragraph is also clause-level (still no heading before it)
    expect(isClauseLevelAnchor("¶2", anchorMap)).toBe(true);
  });
});

// ─── computeClauseStatuses ──────────────────────────────────────────────────────

describe("computeClauseStatuses", () => {
  it("returns empty map for empty anchor map", () => {
    const result = computeClauseStatuses(
      {},
      [],
      new Set(),
      new Set(),
      findingKeyFn,
    );
    expect(result.size).toBe(0);
  });

  it("marks heading anchor as acceptable when no findings exist", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
    };
    const result = computeClauseStatuses(
      anchorMap,
      [],
      new Set(),
      new Set(),
      findingKeyFn,
    );
    expect(result.get("¶1")).toEqual({ state: "acceptable" });
  });

  it("excludes non-clause-level body paragraphs from acceptable dots", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
      "¶2": { path: [0, 1], nodeType: "paragraph", textOffset: 0 },
    };
    const result = computeClauseStatuses(
      anchorMap,
      [],
      new Set(),
      new Set(),
      findingKeyFn,
    );
    expect(result.get("¶1")).toEqual({ state: "acceptable" });
    expect(result.has("¶2")).toBe(false);
  });

  it("returns finding status with correct severity for a single finding", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
    };
    const findings = [makeFinding({ anchorId: "¶1", severity: "critical" })];
    const result = computeClauseStatuses(
      anchorMap,
      findings,
      new Set(),
      new Set(),
      findingKeyFn,
    );
    expect(result.get("¶1")).toEqual({
      state: "finding",
      severity: "critical",
      count: 1,
    });
  });

  it("picks highest severity when multiple findings share an anchor", () => {
    const anchorMap: AnchorMap = {
      "¶3": { path: [0, 2], nodeType: "paragraph", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶3", severity: "informational", category: "vague" }),
      makeFinding({ anchorId: "¶3", severity: "critical", category: "risk" }),
      makeFinding({ anchorId: "¶3", severity: "notable", category: "one_sided" }),
    ];
    const result = computeClauseStatuses(
      anchorMap,
      findings,
      new Set(),
      new Set(),
      findingKeyFn,
    );
    expect(result.get("¶3")).toEqual({
      state: "finding",
      severity: "critical",
      count: 3,
    });
  });

  it("marks anchor as resolved when all findings are dismissed", () => {
    const anchorMap: AnchorMap = {
      "¶2": { path: [0, 1], nodeType: "heading", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶2", severity: "notable", category: "risk" }),
    ];
    const dismissed = new Set(["¶2:risk:0"]);
    const result = computeClauseStatuses(
      anchorMap,
      findings,
      dismissed,
      new Set(),
      findingKeyFn,
    );
    expect(result.get("¶2")).toEqual({ state: "resolved", count: 1 });
  });

  it("marks anchor as resolved when all findings are applied", () => {
    const anchorMap: AnchorMap = {
      "¶5": { path: [0, 4], nodeType: "paragraph", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶5", severity: "critical", category: "risk" }),
    ];
    const applied = new Set(["¶5:risk:0"]);
    const result = computeClauseStatuses(
      anchorMap,
      findings,
      new Set(),
      applied,
      findingKeyFn,
    );
    expect(result.get("¶5")).toEqual({ state: "resolved", count: 1 });
  });

  it("shows finding state when mix of dismissed and unresolved findings", () => {
    const anchorMap: AnchorMap = {
      "¶4": { path: [0, 3], nodeType: "heading", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶4", severity: "informational", category: "vague" }),
      makeFinding({ anchorId: "¶4", severity: "critical", category: "risk" }),
    ];
    // Dismiss only the critical one
    const dismissed = new Set(["¶4:risk:1"]);
    const result = computeClauseStatuses(
      anchorMap,
      findings,
      dismissed,
      new Set(),
      findingKeyFn,
    );
    // Only informational remains unresolved
    expect(result.get("¶4")).toEqual({
      state: "finding",
      severity: "informational",
      count: 1,
    });
  });

  it("shows finding dot on body paragraph (finding-bearing override)", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
      "¶2": { path: [0, 1], nodeType: "paragraph", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶2", severity: "notable" }),
    ];
    const result = computeClauseStatuses(
      anchorMap,
      findings,
      new Set(),
      new Set(),
      findingKeyFn,
    );
    // ¶2 is NOT clause-level (under a heading), but it HAS a finding,
    // so it should still appear
    expect(result.get("¶2")).toEqual({
      state: "finding",
      severity: "notable",
      count: 1,
    });
  });

  it("handles multiple anchors with mixed statuses", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
      "¶2": { path: [0, 1], nodeType: "paragraph", textOffset: 0 },
      "¶3": { path: [0, 2], nodeType: "heading", textOffset: 0 },
      "¶4": { path: [0, 3], nodeType: "paragraph", textOffset: 0 },
      "¶5": { path: [0, 4], nodeType: "heading", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶2", severity: "critical", category: "risk" }),
      makeFinding({ anchorId: "¶4", severity: "notable", category: "one_sided" }),
    ];
    const dismissed = new Set(["¶4:one_sided:1"]);

    const result = computeClauseStatuses(
      anchorMap,
      findings,
      dismissed,
      new Set(),
      findingKeyFn,
    );

    // ¶1: heading, no findings → acceptable
    expect(result.get("¶1")).toEqual({ state: "acceptable" });
    // ¶2: body paragraph with critical finding → finding
    expect(result.get("¶2")).toEqual({ state: "finding", severity: "critical", count: 1 });
    // ¶3: heading, no findings → acceptable
    expect(result.get("¶3")).toEqual({ state: "acceptable" });
    // ¶4: body paragraph, finding dismissed → resolved
    expect(result.get("¶4")).toEqual({ state: "resolved", count: 1 });
    // ¶5: heading, no findings → acceptable
    expect(result.get("¶5")).toEqual({ state: "acceptable" });
  });

  it("handles resolved state with mix of dismissed and applied", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶1", severity: "critical", category: "risk" }),
      makeFinding({ anchorId: "¶1", severity: "notable", category: "vague" }),
    ];
    const dismissed = new Set(["¶1:risk:0"]);
    const applied = new Set(["¶1:vague:1"]);

    const result = computeClauseStatuses(
      anchorMap,
      findings,
      dismissed,
      applied,
      findingKeyFn,
    );
    expect(result.get("¶1")).toEqual({ state: "resolved", count: 2 });
  });

  it("does not include anchors with no findings that are not clause-level", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
      "¶2": { path: [0, 1], nodeType: "paragraph", textOffset: 0 },
      "¶3": { path: [0, 2], nodeType: "paragraph", textOffset: 0 },
    };
    const result = computeClauseStatuses(
      anchorMap,
      [],
      new Set(),
      new Set(),
      findingKeyFn,
    );
    // Only ¶1 (heading) should be present as acceptable
    expect(result.has("¶1")).toBe(true);
    expect(result.has("¶2")).toBe(false);
    expect(result.has("¶3")).toBe(false);
  });

  it("handles findings on anchors not in the anchor map", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶99", severity: "critical" }),
    ];
    const result = computeClauseStatuses(
      anchorMap,
      findings,
      new Set(),
      new Set(),
      findingKeyFn,
    );
    // ¶99 should still show as a finding (finding-bearing override)
    expect(result.get("¶99")).toEqual({
      state: "finding",
      severity: "critical",
      count: 1,
    });
    // ¶1 should be acceptable
    expect(result.get("¶1")).toEqual({ state: "acceptable" });
  });

  it("returns informational as severity when only informational findings exist", () => {
    const anchorMap: AnchorMap = {
      "¶1": { path: [0, 0], nodeType: "heading", textOffset: 0 },
    };
    const findings = [
      makeFinding({ anchorId: "¶1", severity: "informational" }),
    ];
    const result = computeClauseStatuses(
      anchorMap,
      findings,
      new Set(),
      new Set(),
      findingKeyFn,
    );
    expect(result.get("¶1")).toEqual({
      state: "finding",
      severity: "informational",
      count: 1,
    });
  });
});
