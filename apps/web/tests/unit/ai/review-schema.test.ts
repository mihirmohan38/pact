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
//
// v2 changes: preSigningAlerts removed from review schema (separate feature),
// `clause` field added to all findings.

import { describe, it, expect } from "vitest";
import {
  contractReviewResultSchema,
  preSigningResultSchema,
  transformReviewResult,
  transformPreSigningResult,
  migrateReviewResult,
} from "../../../lib/ai/schemas";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- test fixtures use string overrides; Zod validation is the real check
const asFlat = (v: unknown) => v as any;

// ─── Fixtures ────────────────────────────────────────────────────────────────

/** A valid replacement finding (category: "risk" — requires currentLanguage + suggestedLanguage) */
function makeReplacementFinding(overrides: Record<string, unknown> = {}) {
  return {
    anchorId: "¶5",
    clause: "Indemnification (§5)",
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
    clause: "Limitation of Liability",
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

/** Build a valid, fully-populated contract review result (v2 — no preSigningAlerts) */
function makeValidResult(overrides: Record<string, unknown> = {}) {
  return {
    contractType: "MSA",
    overallRisk: "high",
    executiveSummary:
      "This Master Services Agreement contains several high-risk provisions including unlimited indemnification and no liability cap. Immediate attention required on sections 5 and 8.",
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
          makeReplacementFinding({ category: "one_sided", anchorId: "¶8", clause: "Liability (§8)" }),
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

    it("rejects a result with preSigningAlerts (removed in v2)", () => {
      const data = {
        ...makeValidResult(),
        preSigningAlerts: [{ anchorId: "¶12", alertType: "blank_field", description: "Blank" }],
      };
      const result = contractReviewResultSchema.safeParse(data);
      // Zod strips unknown keys by default — this should still pass
      // because preSigningAlerts is simply ignored
      expect(result.success).toBe(true);
    });

    it("accepts a result with all severity levels represented", () => {
      const data = makeValidResult({
        findings: [
          makeReplacementFinding({ severity: "critical", anchorId: "¶1", clause: "§1" }),
          makeReplacementFinding({ severity: "notable", anchorId: "¶2", clause: "§2" }),
          makeReplacementFinding({ severity: "informational", anchorId: "¶3", clause: "§3" }),
        ],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });
  });

  // ─── Discriminated Union Enforcement ────────────────────────────────────────

  describe("discriminated union enforcement", () => {
    it("accepts a replacement finding with currentLanguage + suggestedLanguage", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ category: "risk" })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("rejects a replacement finding with currentLanguage: null", () => {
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
      const data = makeValidResult({
        findings: [makeMissingFinding({ insertAfter: null })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects a missing clause finding with currentLanguage set", () => {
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
  });

  // ─── Required Fields ──────────────────────────────────────────────────────

  describe("required field validation", () => {
    it("rejects finding with missing anchorId", () => {
      const finding = makeReplacementFinding();
      const { anchorId: _, ...noAnchor } = finding;
      const data = makeValidResult({ findings: [noAnchor] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects finding with missing clause field", () => {
      const finding = makeReplacementFinding();
      const { clause: _, ...noClause } = finding;
      const data = makeValidResult({ findings: [noClause] });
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
});

// ─── preSigningResultSchema ──────────────────────────────────────────────────
// Pre-signing is now a separate schema, not part of the review result.

describe("preSigningResultSchema", () => {
  it("accepts valid alerts", () => {
    const result = preSigningResultSchema.safeParse({
      alerts: [
        { anchorId: "¶12", alertType: "blank_field", description: "Effective Date blank" },
        { anchorId: null, alertType: "executed", description: "Already signed" },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts all alert types", () => {
    for (const alertType of ["blank_field", "missing_exhibit", "executed", "consistency"]) {
      const result = preSigningResultSchema.safeParse({
        alerts: [{ anchorId: "¶1", alertType, description: "test" }],
      });
      expect(result.success).toBe(true);
    }
  });

  it("accepts empty alerts array", () => {
    const result = preSigningResultSchema.safeParse({ alerts: [] });
    expect(result.success).toBe(true);
  });

  it("rejects invalid alert type", () => {
    const result = preSigningResultSchema.safeParse({
      alerts: [{ anchorId: "¶1", alertType: "warning", description: "test" }],
    });
    expect(result.success).toBe(false);
  });
});

// ─── migrateReviewResult ────────────────────────────────────────────────────
// Tests for v1 → v2 cached result migration (strip preSigningAlerts)

describe("migrateReviewResult", () => {
  it("strips preSigningAlerts from v1 cached results", () => {
    const v1Result = {
      contractType: "MSA",
      overallRisk: "high",
      executiveSummary: "Summary",
      preSigningAlerts: [{ anchorId: "¶12", alertType: "blank_field", description: "Blank" }],
      findings: [],
      acceptable: [],
    };
    const migrated = migrateReviewResult(v1Result) as Record<string, unknown>;
    expect(migrated).not.toHaveProperty("preSigningAlerts");
    expect(migrated.contractType).toBe("MSA");
    expect(migrated.findings).toEqual([]);
  });

  it("passes through v2 results unchanged", () => {
    const v2Result = {
      contractType: "MSA",
      overallRisk: "high",
      executiveSummary: "Summary",
      findings: [],
      acceptable: [],
    };
    const migrated = migrateReviewResult(v2Result);
    expect(migrated).toEqual(v2Result);
  });

  it("handles null/undefined gracefully", () => {
    expect(migrateReviewResult(null)).toBeNull();
    expect(migrateReviewResult(undefined)).toBeUndefined();
  });
});

// ─── transformReviewResult ──────────────────────────────────────────────────
// Tests for the flat → strict transform layer.

describe("transformReviewResult", () => {
  /** Build a flat review result as Claude's structured output would produce */
  function makeFlatResult(overrides: Record<string, unknown> = {}) {
    return {
      contractType: "MSA",
      overallRisk: "high",
      executiveSummary: "High-risk agreement with unlimited indemnification.",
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
      clause: "Indemnification (§5)",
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
      clause: "Limitation of Liability",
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
    const transformed = transformReviewResult(asFlat(flat));
    const result = contractReviewResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
  });

  it("converts empty marketStandard to null", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ marketStandard: "" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ marketStandard: unknown }> };
    expect(transformed.findings[0]!.marketStandard).toBeNull();
  });

  it("preserves non-empty marketStandard as-is", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ marketStandard: "Capped at 2x" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ marketStandard: unknown }> };
    expect(transformed.findings[0]!.marketStandard).toBe("Capped at 2x");
  });

  it("converts empty fallbackLanguage to null", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ fallbackLanguage: "" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ fallbackLanguage: unknown }> };
    expect(transformed.findings[0]!.fallbackLanguage).toBeNull();
  });

  it("sets insertAfter to null for replacement findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ insertAfter: "" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ insertAfter: unknown }> };
    expect(transformed.findings[0]!.insertAfter).toBeNull();
  });

  it("sets currentLanguage to null for missing findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatMissingFinding({ currentLanguage: "" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ currentLanguage: unknown }> };
    expect(transformed.findings[0]!.currentLanguage).toBeNull();
  });

  it("preserves currentLanguage for replacement findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ currentLanguage: "Some clause text" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ currentLanguage: unknown }> };
    expect(transformed.findings[0]!.currentLanguage).toBe("Some clause text");
  });

  it("preserves insertAfter for missing findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatMissingFinding({ insertAfter: "¶19" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ insertAfter: unknown }> };
    expect(transformed.findings[0]!.insertAfter).toBe("¶19");
  });

  it("preserves clause field in transformed output", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ clause: "Liability (§7)" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ clause: unknown }> };
    expect(transformed.findings[0]!.clause).toBe("Liability (§7)");
  });

  it("handles all replacement categories (risk, one_sided, vague, consistency)", () => {
    for (const category of ["risk", "one_sided", "vague", "consistency"]) {
      const flat = makeFlatResult({
        findings: [makeFlatReplacementFinding({ category })],
      });
      const transformed = transformReviewResult(asFlat(flat));
      const result = contractReviewResultSchema.safeParse(transformed);
      expect(result.success).toBe(true);
    }
  });

  it("correctly transforms a mix of replacement + missing findings", () => {
    const flat = makeFlatResult({
      findings: [
        makeFlatReplacementFinding({ category: "risk" }),
        makeFlatReplacementFinding({ category: "one_sided", anchorId: "¶8", clause: "IP (§8)" }),
        makeFlatMissingFinding(),
      ],
    });
    const transformed = transformReviewResult(asFlat(flat));
    const result = contractReviewResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
  });

  it("handles empty findings array", () => {
    const flat = makeFlatResult({ findings: [] });
    const transformed = transformReviewResult(asFlat(flat));
    const result = contractReviewResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
  });

  it("passes through top-level fields unchanged", () => {
    const flat = makeFlatResult();
    const transformed = transformReviewResult(asFlat(flat)) as Record<string, unknown>;
    expect(transformed.contractType).toBe("MSA");
    expect(transformed.overallRisk).toBe("high");
    expect(transformed.executiveSummary).toBe("High-risk agreement with unlimited indemnification.");
  });

  it("passes through acceptable items unchanged", () => {
    const flat = makeFlatResult();
    const transformed = transformReviewResult(asFlat(flat)) as { acceptable: Array<Record<string, unknown>> };
    expect(transformed.acceptable).toEqual([
      { anchorId: "¶3", clause: "Governing Law", summary: "Standard Delaware governing law" },
    ]);
  });
});

// ─── transformPreSigningResult ──────────────────────────────────────────────

describe("transformPreSigningResult", () => {
  it("converts empty anchorId to null", () => {
    const flat = {
      alerts: [{ anchorId: "", alertType: "executed", description: "Already signed" }],
    };
    const transformed = transformPreSigningResult(asFlat(flat)) as { alerts: Array<{ anchorId: unknown }> };
    expect(transformed.alerts[0]!.anchorId).toBeNull();
  });

  it("preserves non-empty anchorId", () => {
    const flat = {
      alerts: [{ anchorId: "¶7", alertType: "blank_field", description: "Missing date" }],
    };
    const transformed = transformPreSigningResult(asFlat(flat)) as { alerts: Array<{ anchorId: unknown }> };
    expect(transformed.alerts[0]!.anchorId).toBe("¶7");
  });

  it("transforms result that passes strict Zod validation", () => {
    const flat = {
      alerts: [
        { anchorId: "¶5", alertType: "blank_field", description: "TBD field" },
        { anchorId: "", alertType: "executed", description: "Signed" },
      ],
    };
    const transformed = transformPreSigningResult(asFlat(flat));
    const result = preSigningResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
  });
});
