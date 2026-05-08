// apps/web/tests/unit/ai/delta-wiring.test.ts
//
// Pure logic tests for delta review → annotation card wiring.
//
// Test strategy:
//   - buildTriageBadgeMap: verify mark ID → badge mapping for various finding configurations.
//   - isCounterpartyAuthor: verify party detection from partyMap for all edge cases.
//   - No React, no DOM, no mocks — pure function tests.

import { describe, it, expect } from "vitest";
import { buildTriageBadgeMap, isCounterpartyAuthor } from "../../../lib/ai/triage-badges";
import type { ReviewFinding } from "../../../components/editor/hooks/useAiAnalysis";

// ─── Test Fixtures ──────────────────────────────────────────────────────────

/** Minimal ReviewFinding with required fields. Override as needed per test. */
function makeFinding(overrides: Partial<ReviewFinding> = {}): ReviewFinding {
  return {
    anchorId: "¶1",
    clause: "Section 1",
    severity: "notable",
    category: "risk",
    finding: "This clause exposes unlimited liability.",
    rationale: "No liability cap defined.",
    negotiability: "high",
    customerData: false,
    escalateTo: [],
    currentLanguage: "The Company shall be liable for all damages.",
    suggestedLanguage: "The Company's liability shall not exceed $1M.",
    insertAfter: null,
    linkedMarkId: null,
    ...overrides,
  };
}

// ─── buildTriageBadgeMap ────────────────────────────────────────────────────

describe("buildTriageBadgeMap", () => {
  const ANALYSIS_ID = "analysis-001";

  it("maps finding with linkedMarkId to an entry in the map", () => {
    const findings = [
      makeFinding({
        linkedMarkId: "mark-abc",
        severity: "critical",
        finding: "Unlimited liability clause.",
      }),
    ];

    const map = buildTriageBadgeMap(findings, ANALYSIS_ID);

    expect(map.size).toBe(1);
    expect(map.get("mark-abc")).toEqual({
      severity: "critical",
      summary: "Unlimited liability clause.",
      analysisId: ANALYSIS_ID,
      findingIndex: 0,
    });
  });

  it("skips findings without linkedMarkId", () => {
    const findings = [
      makeFinding({ linkedMarkId: null, finding: "Missing indemnification clause." }),
    ];

    const map = buildTriageBadgeMap(findings, ANALYSIS_ID);

    expect(map.size).toBe(0);
  });

  it("handles mix of linked and unlinked findings", () => {
    const findings = [
      makeFinding({ linkedMarkId: "mark-1", severity: "critical", finding: "Critical issue" }),
      makeFinding({ linkedMarkId: null, finding: "Missing clause" }),
      makeFinding({ linkedMarkId: "mark-2", severity: "informational", finding: "Minor note" }),
    ];

    const map = buildTriageBadgeMap(findings, ANALYSIS_ID);

    expect(map.size).toBe(2);
    expect(map.has("mark-1")).toBe(true);
    expect(map.has("mark-2")).toBe(true);

    // Verify findingIndex reflects position in the original array
    expect(map.get("mark-1")!.findingIndex).toBe(0);
    expect(map.get("mark-2")!.findingIndex).toBe(2);
  });

  it("returns empty map for empty findings array", () => {
    const map = buildTriageBadgeMap([], ANALYSIS_ID);
    expect(map.size).toBe(0);
  });

  it("preserves severity and summary from each finding", () => {
    const findings = [
      makeFinding({
        linkedMarkId: "mark-a",
        severity: "informational",
        finding: "Standard boilerplate language.",
      }),
      makeFinding({
        linkedMarkId: "mark-b",
        severity: "notable",
        finding: "One-sided termination clause.",
      }),
    ];

    const map = buildTriageBadgeMap(findings, ANALYSIS_ID);

    expect(map.get("mark-a")).toMatchObject({
      severity: "informational",
      summary: "Standard boilerplate language.",
    });
    expect(map.get("mark-b")).toMatchObject({
      severity: "notable",
      summary: "One-sided termination clause.",
    });
  });

  it("last finding wins when multiple findings reference the same markId", () => {
    const findings = [
      makeFinding({
        linkedMarkId: "mark-dup",
        severity: "notable",
        finding: "First finding on this mark.",
      }),
      makeFinding({
        linkedMarkId: "mark-dup",
        severity: "critical",
        finding: "Second finding on this mark.",
      }),
    ];

    const map = buildTriageBadgeMap(findings, ANALYSIS_ID);

    expect(map.size).toBe(1);
    // Last one wins (natural Map.set behavior)
    expect(map.get("mark-dup")).toMatchObject({
      severity: "critical",
      summary: "Second finding on this mark.",
      findingIndex: 1,
    });
  });
});

// ─── isCounterpartyAuthor ───────────────────────────────────────────────────

describe("isCounterpartyAuthor", () => {
  it("returns true when author is mapped as counterparty", () => {
    const partyMap = { Alice: "internal", Bob: "counterparty" };
    expect(isCounterpartyAuthor("Bob", partyMap)).toBe(true);
  });

  it("returns false when author is mapped as internal", () => {
    const partyMap = { Alice: "internal", Bob: "counterparty" };
    expect(isCounterpartyAuthor("Alice", partyMap)).toBe(false);
  });

  it("returns false when author is not in partyMap", () => {
    const partyMap = { Alice: "internal" };
    expect(isCounterpartyAuthor("Charlie", partyMap)).toBe(false);
  });

  it("returns false when partyMap is null", () => {
    expect(isCounterpartyAuthor("Alice", null)).toBe(false);
  });

  it("returns false when authorName is null", () => {
    const partyMap = { Alice: "internal" };
    expect(isCounterpartyAuthor(null, partyMap)).toBe(false);
  });

  it("returns false when both arguments are null", () => {
    expect(isCounterpartyAuthor(null, null)).toBe(false);
  });

  it("returns false for empty partyMap", () => {
    expect(isCounterpartyAuthor("Alice", {})).toBe(false);
  });

  it("is case-sensitive on author name", () => {
    const partyMap = { Bob: "counterparty" };
    expect(isCounterpartyAuthor("bob", partyMap)).toBe(false);
    expect(isCounterpartyAuthor("BOB", partyMap)).toBe(false);
    expect(isCounterpartyAuthor("Bob", partyMap)).toBe(true);
  });
});
