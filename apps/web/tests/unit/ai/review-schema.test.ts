// apps/web/tests/unit/ai/review-schema.test.ts
//
// Unit tests for the contractReviewResultSchema (contract review AI output).
//
// These tests verify the Zod schema that validates Claude's JSON output for
// the combined contract review feature. The schema uses a discriminated union
// on `category` to enforce different required fields for replacement findings
// vs. missing clause findings. This is critical because:
//   - Replacement findings MUST have currentLanguage + suggestedLanguage
//   - Missing clause findings MUST have insertAfter + suggestedLanguage,
//     and MUST NOT have currentLanguage
//   - Getting this wrong means Apply actions silently fail in the frontend

import { describe, it, expect } from "vitest";
import { contractReviewResultSchema, transformReviewResult } from "../../../lib/ai/schemas";

// ─── Fixtures ────────────────────────────────────────────────────────────────

/** A valid replacement finding (category: "risk" — requires currentLanguage + suggestedLanguage) */
function makeReplacementFinding(overrides: Record<string, unknown> = {}) {
  return {
    anchorId: "¶5",
    severity: "critical",
    category: "risk",
    finding: "Unlimited indemnification favoring counterparty",
    rationale: "No cap on indemnity exposure for IP infringement claims",
    marketStandard: "Typically capped at 2x annual contract value",
    negotiability: "high",
    currentLanguage: "Vendor shall indemnify Client for all losses without limitation.",
    suggestedLanguage:
      "Vendor shall indemnify Client for losses up to the total fees paid under this Agreement.",
    fallbackLanguage:
      "Vendor shall indemnify Client for direct losses, capped at 2x annual fees.",
    insertAfter: null,
    ...overrides,
  };
}

/** A valid missing clause finding (category: "missing" — requires insertAfter + suggestedLanguage) */
function makeMissingFinding(overrides: Record<string, unknown> = {}) {
  return {
    anchorId: "¶20",
    severity: "notable",
    category: "missing",
    finding: "No limitation of liability clause",
    rationale: "Without a liability cap, exposure is theoretically unlimited",
    marketStandard: "Standard in all commercial agreements",
    negotiability: "high",
    currentLanguage: null,
    suggestedLanguage:
      "Neither party's aggregate liability shall exceed the total fees paid in the 12 months preceding the claim.",
    fallbackLanguage: null,
    insertAfter: "¶19",
    ...overrides,
  };
}

/** A valid acceptable item */
function makeAcceptable(overrides: Record<string, unknown> = {}) {
  return {
    anchorId: "¶3",
    clause: "Governing Law",
    summary: "Delaware governing law is standard for both parties' jurisdictions",
    ...overrides,
  };
}

/** A valid pre-signing alert */
function makeAlert(overrides: Record<string, unknown> = {}) {
  return {
    anchorId: "¶12",
    alertType: "blank_field",
    description: "Effective Date field is blank — must be filled before execution",
    ...overrides,
  };
}

/** Build a valid, fully-populated contract review result */
function makeValidResult(overrides: Record<string, unknown> = {}) {
  return {
    contractType: "MSA",
    overallRisk: "high",
    executiveSummary:
      "This Master Services Agreement contains several high-risk provisions including unlimited indemnification and no liability cap. Immediate attention required on sections 5 and 8.",
    preSigningAlerts: [makeAlert()],
    findings: [makeReplacementFinding(), makeMissingFinding()],
    acceptable: [makeAcceptable()],
    ...overrides,
  };
}

// ─── Valid Results ───────────────────────────────────────────────────────────

describe("contractReviewResultSchema", () => {
  describe("valid results", () => {
    it("accepts a complete result with all fields populated", () => {
      const result = contractReviewResultSchema.safeParse(makeValidResult());
      expect(result.success).toBe(true);
    });

    it("accepts a result with mixed finding types (replacement + missing clause)", () => {
      const data = makeValidResult({
        findings: [
          makeReplacementFinding({ category: "risk" }),
          makeReplacementFinding({ category: "one_sided", anchorId: "¶8" }),
          makeMissingFinding(),
        ],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("accepts a result with empty findings array (all clauses acceptable)", () => {
      const data = makeValidResult({ findings: [] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("accepts a result with no pre-signing alerts", () => {
      const data = makeValidResult({ preSigningAlerts: [] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("accepts a result with all severity levels represented", () => {
      const data = makeValidResult({
        findings: [
          makeReplacementFinding({ severity: "critical", anchorId: "¶1" }),
          makeReplacementFinding({ severity: "notable", anchorId: "¶2" }),
          makeReplacementFinding({ severity: "informational", anchorId: "¶3" }),
        ],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });
  });

  // ─── Discriminated Union Enforcement ────────────────────────────────────────

  describe("discriminated union enforcement", () => {
    it("accepts a replacement finding with currentLanguage + suggestedLanguage", () => {
      // Replacement categories: "risk", "one_sided", "vague", "consistency"
      const data = makeValidResult({
        findings: [makeReplacementFinding({ category: "risk" })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("rejects a replacement finding with currentLanguage: null", () => {
      // Replacement findings MUST have currentLanguage — it's required for
      // the Apply action to find the text to replace in the editor
      const data = makeValidResult({
        findings: [makeReplacementFinding({ currentLanguage: null })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("accepts a missing clause finding with insertAfter + suggestedLanguage", () => {
      const data = makeValidResult({
        findings: [makeMissingFinding()],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("rejects a missing clause finding with insertAfter: null", () => {
      // Missing clause findings MUST specify where to insert — without insertAfter,
      // the Apply action doesn't know where to put the new text
      const data = makeValidResult({
        findings: [makeMissingFinding({ insertAfter: null })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects a missing clause finding with currentLanguage set", () => {
      // Missing clauses don't have existing text to reference — currentLanguage
      // must be null. Having it set would confuse the Apply action.
      const data = makeValidResult({
        findings: [
          makeMissingFinding({ currentLanguage: "Some existing text" }),
        ],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("accepts all replacement categories (risk, one_sided, vague, consistency)", () => {
      for (const category of ["risk", "one_sided", "vague", "consistency"]) {
        const data = makeValidResult({
          findings: [
            makeReplacementFinding({ category, anchorId: `¶${category}` }),
          ],
        });
        const result = contractReviewResultSchema.safeParse(data);
        expect(result.success).toBe(true);
      }
    });
  });

  // ─── Nullable Fields ────────────────────────────────────────────────────────

  describe("nullable fields", () => {
    it("accepts null fallbackLanguage (no compromise position available)", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ fallbackLanguage: null })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("accepts null marketStandard (not applicable for this clause type)", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ marketStandard: null })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("accepts pre-signing alert with null anchorId (document-level alert)", () => {
      // Some alerts apply to the whole document, not a specific paragraph
      // e.g., "This document appears to already be executed"
      const data = makeValidResult({
        preSigningAlerts: [makeAlert({ anchorId: null })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });
  });

  // ─── Invalid Enum Values ──────────────────────────────────────────────────

  describe("enum validation", () => {
    it("rejects invalid severity enum value", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ severity: "extreme" })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects invalid category enum value", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ category: "typo" })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects invalid overallRisk enum value", () => {
      const data = makeValidResult({ overallRisk: "extreme" });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("only accepts high | medium | low for overallRisk", () => {
      for (const risk of ["high", "medium", "low"]) {
        const data = makeValidResult({ overallRisk: risk });
        const result = contractReviewResultSchema.safeParse(data);
        expect(result.success).toBe(true);
      }
    });

    it("rejects invalid negotiability enum value", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ negotiability: "maybe" })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects invalid alertType enum value", () => {
      const data = makeValidResult({
        preSigningAlerts: [makeAlert({ alertType: "warning" })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });
  });

  // ─── Missing Required Fields ──────────────────────────────────────────────

  describe("required field validation", () => {
    it("rejects finding with missing anchorId", () => {
      const finding = makeReplacementFinding();
      const { anchorId: _, ...noAnchor } = finding;
      const data = makeValidResult({ findings: [noAnchor] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects finding with missing finding field", () => {
      const f = makeReplacementFinding();
      const { finding: _, ...noFinding } = f;
      const data = makeValidResult({ findings: [noFinding] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects finding with missing rationale", () => {
      const f = makeReplacementFinding();
      const { rationale: _, ...noRationale } = f;
      const data = makeValidResult({ findings: [noRationale] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects result with missing executiveSummary", () => {
      const { executiveSummary: _, ...noSummary } = makeValidResult();
      const result = contractReviewResultSchema.safeParse(noSummary);
      expect(result.success).toBe(false);
    });

    it("rejects result with missing overallRisk", () => {
      const { overallRisk: _, ...noRisk } = makeValidResult();
      const result = contractReviewResultSchema.safeParse(noRisk);
      expect(result.success).toBe(false);
    });

    it("rejects result with missing contractType", () => {
      const { contractType: _, ...noType } = makeValidResult();
      const result = contractReviewResultSchema.safeParse(noType);
      expect(result.success).toBe(false);
    });
  });

  // ─── Executive Summary ────────────────────────────────────────────────────

  describe("executiveSummary validation", () => {
    it("accepts a non-empty executive summary string", () => {
      const data = makeValidResult({
        executiveSummary: "Low-risk agreement with standard terms.",
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });
  });

  // ─── Acceptable Items ─────────────────────────────────────────────────────

  describe("acceptable items", () => {
    it("accepts valid acceptable items", () => {
      const data = makeValidResult({
        acceptable: [
          makeAcceptable(),
          makeAcceptable({
            anchorId: "¶10",
            clause: "Termination",
            summary: "Standard mutual termination for convenience with 30 days notice",
          }),
        ],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("accepts empty acceptable array", () => {
      const data = makeValidResult({ acceptable: [] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("rejects acceptable item missing anchorId", () => {
      const { anchorId: _, ...noAnchor } = makeAcceptable();
      const data = makeValidResult({ acceptable: [noAnchor] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects acceptable item missing clause", () => {
      const { clause: _, ...noClause } = makeAcceptable();
      const data = makeValidResult({ acceptable: [noClause] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects acceptable item missing summary", () => {
      const { summary: _, ...noSummary } = makeAcceptable();
      const data = makeValidResult({ acceptable: [noSummary] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });
  });

  // ─── Pre-Signing Alerts ─────────────────────────────────────────────────

  describe("pre-signing alerts", () => {
    it("accepts all valid alert types", () => {
      for (const alertType of ["blank_field", "missing_exhibit", "executed", "consistency"]) {
        const data = makeValidResult({
          preSigningAlerts: [makeAlert({ alertType })],
        });
        const result = contractReviewResultSchema.safeParse(data);
        expect(result.success).toBe(true);
      }
    });

    it("accepts alert with null anchorId (document-level alert)", () => {
      const data = makeValidResult({
        preSigningAlerts: [
          makeAlert({
            anchorId: null,
            alertType: "executed",
            description: "This document appears to already be signed",
          }),
        ],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });
  });
});

// ─── transformReviewResult ──────────────────────────────────────────────────
// Tests for the flat → strict transform layer. This is the bridge between
// Claude's structured output (flat schema, no null) and our strict Zod schema
// (discriminated union, nullable fields). Every transform behavior must be
// tested because a bug here means invalid data silently enters the pipeline.

describe("transformReviewResult", () => {
  /** Build a flat review result as Claude's structured output would produce */
  function makeFlatResult(overrides: Record<string, unknown> = {}) {
    return {
      contractType: "MSA",
      overallRisk: "high",
      executiveSummary: "High-risk agreement with unlimited indemnification.",
      preSigningAlerts: [
        {
          anchorId: "¶12",
          alertType: "blank_field",
          description: "Effective Date field is blank",
        },
      ],
      findings: [makeFlatReplacementFinding(), makeFlatMissingFinding()],
      acceptable: [
        {
          anchorId: "¶3",
          clause: "Governing Law",
          summary: "Standard Delaware governing law",
        },
      ],
      ...overrides,
    };
  }

  /** Flat replacement finding — uses "" for insertAfter (not applicable) */
  function makeFlatReplacementFinding(overrides: Record<string, unknown> = {}) {
    return {
      anchorId: "¶5",
      severity: "critical",
      category: "risk",
      finding: "Unlimited indemnification",
      rationale: "No cap on indemnity exposure",
      marketStandard: "Capped at 2x annual fees",
      negotiability: "high",
      currentLanguage: "Vendor shall indemnify without limitation.",
      suggestedLanguage: "Vendor shall indemnify up to total fees paid.",
      fallbackLanguage: "Vendor shall indemnify up to 2x annual fees.",
      insertAfter: "",
      ...overrides,
    };
  }

  /** Flat missing finding — uses "" for currentLanguage (no existing text) */
  function makeFlatMissingFinding(overrides: Record<string, unknown> = {}) {
    return {
      anchorId: "¶20",
      severity: "notable",
      category: "missing",
      finding: "No limitation of liability",
      rationale: "Unlimited exposure without a cap",
      marketStandard: "Standard in all commercial agreements",
      negotiability: "high",
      currentLanguage: "",
      suggestedLanguage: "Neither party's liability shall exceed fees paid in trailing 12 months.",
      fallbackLanguage: "",
      insertAfter: "¶19",
      ...overrides,
    };
  }

  it("transforms a flat result into a shape that passes strict Zod validation", () => {
    const flat = makeFlatResult();
    const transformed = transformReviewResult(flat);
    const result = contractReviewResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
  });

  // ── Empty string → null conversions ────────────────────────────────────────

  it("converts empty marketStandard to null", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ marketStandard: "" })],
    });
    const transformed = transformReviewResult(flat) as { findings: Array<{ marketStandard: unknown }> };
    expect(transformed.findings[0]!.marketStandard).toBeNull();
  });

  it("preserves non-empty marketStandard as-is", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ marketStandard: "Capped at 2x" })],
    });
    const transformed = transformReviewResult(flat) as { findings: Array<{ marketStandard: unknown }> };
    expect(transformed.findings[0]!.marketStandard).toBe("Capped at 2x");
  });

  it("converts empty fallbackLanguage to null", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ fallbackLanguage: "" })],
    });
    const transformed = transformReviewResult(flat) as { findings: Array<{ fallbackLanguage: unknown }> };
    expect(transformed.findings[0]!.fallbackLanguage).toBeNull();
  });

  it("converts empty alert anchorId to null (document-level alert)", () => {
    const flat = makeFlatResult({
      preSigningAlerts: [
        { anchorId: "", alertType: "executed", description: "Already signed" },
      ],
    });
    const transformed = transformReviewResult(flat) as { preSigningAlerts: Array<{ anchorId: unknown }> };
    expect(transformed.preSigningAlerts[0]!.anchorId).toBeNull();
  });

  it("preserves non-empty alert anchorId as-is", () => {
    const flat = makeFlatResult({
      preSigningAlerts: [
        { anchorId: "¶7", alertType: "blank_field", description: "Missing date" },
      ],
    });
    const transformed = transformReviewResult(flat) as { preSigningAlerts: Array<{ anchorId: unknown }> };
    expect(transformed.preSigningAlerts[0]!.anchorId).toBe("¶7");
  });

  // ── Category-based field routing ───────────────────────────────────────────

  it("sets insertAfter to null for replacement findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ insertAfter: "" })],
    });
    const transformed = transformReviewResult(flat) as { findings: Array<{ insertAfter: unknown }> };
    expect(transformed.findings[0]!.insertAfter).toBeNull();
  });

  it("sets currentLanguage to null for missing findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatMissingFinding({ currentLanguage: "" })],
    });
    const transformed = transformReviewResult(flat) as { findings: Array<{ currentLanguage: unknown }> };
    expect(transformed.findings[0]!.currentLanguage).toBeNull();
  });

  it("preserves currentLanguage for replacement findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ currentLanguage: "Some clause text" })],
    });
    const transformed = transformReviewResult(flat) as { findings: Array<{ currentLanguage: unknown }> };
    expect(transformed.findings[0]!.currentLanguage).toBe("Some clause text");
  });

  it("preserves insertAfter for missing findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatMissingFinding({ insertAfter: "¶19" })],
    });
    const transformed = transformReviewResult(flat) as { findings: Array<{ insertAfter: unknown }> };
    expect(transformed.findings[0]!.insertAfter).toBe("¶19");
  });

  // ── All replacement categories ─────────────────────────────────────────────

  it("handles all replacement categories (risk, one_sided, vague, consistency)", () => {
    for (const category of ["risk", "one_sided", "vague", "consistency"]) {
      const flat = makeFlatResult({
        findings: [makeFlatReplacementFinding({ category })],
      });
      const transformed = transformReviewResult(flat);
      const result = contractReviewResultSchema.safeParse(transformed);
      expect(result.success).toBe(true);
    }
  });

  // ── Mixed findings ─────────────────────────────────────────────────────────

  it("correctly transforms a mix of replacement + missing findings", () => {
    const flat = makeFlatResult({
      findings: [
        makeFlatReplacementFinding({ category: "risk" }),
        makeFlatReplacementFinding({ category: "one_sided", anchorId: "¶8" }),
        makeFlatMissingFinding(),
      ],
    });
    const transformed = transformReviewResult(flat);
    const result = contractReviewResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
  });

  // ── Empty arrays ───────────────────────────────────────────────────────────

  it("handles empty findings array", () => {
    const flat = makeFlatResult({ findings: [] });
    const transformed = transformReviewResult(flat);
    const result = contractReviewResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
  });

  it("handles empty preSigningAlerts array", () => {
    const flat = makeFlatResult({ preSigningAlerts: [] });
    const transformed = transformReviewResult(flat);
    const result = contractReviewResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
  });

  // ── Passthrough fields ─────────────────────────────────────────────────────

  it("passes through top-level fields unchanged", () => {
    const flat = makeFlatResult();
    const transformed = transformReviewResult(flat) as Record<string, unknown>;
    expect(transformed.contractType).toBe("MSA");
    expect(transformed.overallRisk).toBe("high");
    expect(transformed.executiveSummary).toBe("High-risk agreement with unlimited indemnification.");
  });

  it("passes through acceptable items unchanged", () => {
    const flat = makeFlatResult();
    const transformed = transformReviewResult(flat) as { acceptable: Array<Record<string, unknown>> };
    expect(transformed.acceptable).toEqual([
      { anchorId: "¶3", clause: "Governing Law", summary: "Standard Delaware governing law" },
    ]);
  });
});
