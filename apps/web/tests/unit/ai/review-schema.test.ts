// apps/web/tests/unit/ai/review-schema.test.ts
//
// Unit tests for the contractReviewResultSchema (contract review AI output).
//
// v2 changes:
//   - Review result is findings-only (no contractType, overallRisk, executiveSummary, acceptable)
//   - Added: `delete` category, `customerData` boolean, `escalateTo` team tags
//   - Removed: `marketStandard`, `fallbackLanguage` from findings
//   - Three finding actions: Replace, Missing (Add), Delete
//   - migrateReviewResult handles v1→v2 cached result migration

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
    rationale: "No cap on indemnity exposure for IP infringement claims. This creates unlimited financial exposure.",
    negotiability: "high",
    customerData: false,
    escalateTo: [],
    currentLanguage: "Vendor shall indemnify Client for all losses without limitation.",
    suggestedLanguage:
      "Vendor shall indemnify Client for losses up to the total fees paid under this Agreement.",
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
    negotiability: "high",
    customerData: false,
    escalateTo: ["legal"],
    currentLanguage: null,
    suggestedLanguage:
      "Neither party's aggregate liability shall exceed the total fees paid in the 12 months preceding the claim.",
    insertAfter: "¶19",
    ...overrides,
  };
}

/** A valid delete finding (category: "delete" — requires currentLanguage, suggestedLanguage null) */
function makeDeleteFinding(overrides: Record<string, unknown> = {}) {
  return {
    anchorId: "¶30",
    clause: "Non-Compete (§12)",
    severity: "notable",
    category: "delete",
    finding: "Overbroad non-compete clause likely unenforceable",
    rationale: "This non-compete is geographically unlimited and has no time restriction. It would not be enforced in most jurisdictions.",
    negotiability: "high",
    customerData: false,
    escalateTo: [],
    currentLanguage: "Provider shall not engage in any competing business activity worldwide.",
    suggestedLanguage: null,
    insertAfter: null,
    ...overrides,
  };
}

/** Build a valid, fully-populated v2 contract review result (findings only) */
function makeValidResult(overrides: Record<string, unknown> = {}) {
  return {
    findings: [makeReplacementFinding(), makeMissingFinding(), makeDeleteFinding()],
    ...overrides,
  };
}

// ─── Valid Results ───────────────────────────────────────────────────────────

describe("contractReviewResultSchema", () => {
  describe("valid results", () => {
    it("accepts a complete result with all finding types", () => {
      const result = contractReviewResultSchema.safeParse(makeValidResult());
      expect(result.success).toBe(true);
    });

    it("accepts a result with mixed finding types (replacement + missing + delete)", () => {
      const data = makeValidResult({
        findings: [
          makeReplacementFinding({ category: "risk" }),
          makeReplacementFinding({ category: "one_sided", anchorId: "¶8", clause: "Liability (§8)" }),
          makeMissingFinding(),
          makeDeleteFinding(),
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

    it("strips unknown top-level fields (v1 fields like contractType, overallRisk)", () => {
      const data = {
        ...makeValidResult(),
        contractType: "MSA",
        overallRisk: "high",
        executiveSummary: "Old summary",
        acceptable: [{ anchorId: "¶3", clause: "Governing Law", summary: "Fine" }],
      };
      // Zod strips unknown keys by default — this should still pass
      const result = contractReviewResultSchema.safeParse(data);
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

    it("accepts a delete finding with currentLanguage and null suggestedLanguage", () => {
      const data = makeValidResult({
        findings: [makeDeleteFinding()],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("rejects a delete finding with suggestedLanguage set", () => {
      const data = makeValidResult({
        findings: [makeDeleteFinding({ suggestedLanguage: "Some text" })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("rejects a delete finding with currentLanguage: null", () => {
      const data = makeValidResult({
        findings: [makeDeleteFinding({ currentLanguage: null })],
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

  // ─── New v2 Fields ──────────────────────────────────────────────────────────

  describe("v2 fields", () => {
    it("accepts customerData: true", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ customerData: true })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("rejects missing customerData field", () => {
      const finding = makeReplacementFinding();
      const { customerData: _, ...noCustomerData } = finding;
      const data = makeValidResult({ findings: [noCustomerData] });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("accepts valid escalateTo tags", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({
          escalateTo: ["legal", "privacy", "compliance", "fincrime"],
        })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("accepts empty escalateTo array", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ escalateTo: [] })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(true);
    });

    it("rejects invalid escalateTo tag", () => {
      const data = makeValidResult({
        findings: [makeReplacementFinding({ escalateTo: ["marketing"] })],
      });
      const result = contractReviewResultSchema.safeParse(data);
      expect(result.success).toBe(false);
    });

    it("accepts all valid escalateTo tags", () => {
      const allTags = ["legal", "privacy", "compliance", "fincrime", "finance", "engineering", "security", "commercial"];
      const data = makeValidResult({
        findings: [makeReplacementFinding({ escalateTo: allTags })],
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

    it("rejects result with missing findings array", () => {
      const result = contractReviewResultSchema.safeParse({});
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
// Tests for v1 → v2 cached result migration

describe("migrateReviewResult", () => {
  it("strips v1 top-level fields (preSigningAlerts, contractType, overallRisk, executiveSummary, acceptable)", () => {
    const v1Result = {
      contractType: "MSA",
      overallRisk: "high",
      executiveSummary: "Summary",
      preSigningAlerts: [{ anchorId: "¶12", alertType: "blank_field", description: "Blank" }],
      acceptable: [{ anchorId: "¶3", clause: "Gov Law", summary: "Fine" }],
      findings: [],
    };
    const migrated = migrateReviewResult(v1Result) as Record<string, unknown>;
    expect(migrated).not.toHaveProperty("preSigningAlerts");
    expect(migrated).not.toHaveProperty("contractType");
    expect(migrated).not.toHaveProperty("overallRisk");
    expect(migrated).not.toHaveProperty("executiveSummary");
    expect(migrated).not.toHaveProperty("acceptable");
    expect(migrated.findings).toEqual([]);
  });

  it("migrates v1 findings: strips marketStandard/fallbackLanguage, adds customerData/escalateTo", () => {
    const v1Result = {
      contractType: "MSA",
      overallRisk: "high",
      executiveSummary: "Summary",
      findings: [{
        anchorId: "¶5",
        clause: "Liability",
        severity: "critical",
        category: "risk",
        finding: "Test",
        rationale: "Reason",
        marketStandard: "2x fees",
        negotiability: "high",
        fallbackLanguage: "Compromise text",
        currentLanguage: "Original",
        suggestedLanguage: "Replacement",
        insertAfter: null,
      }],
      acceptable: [],
    };
    const migrated = migrateReviewResult(v1Result) as { findings: Array<Record<string, unknown>> };
    const finding = migrated.findings[0]!;
    expect(finding).not.toHaveProperty("marketStandard");
    expect(finding).not.toHaveProperty("fallbackLanguage");
    expect(finding.customerData).toBe(false);
    expect(finding.escalateTo).toEqual([]);
    expect(finding.anchorId).toBe("¶5");
    expect(finding.currentLanguage).toBe("Original");
  });

  it("preserves existing v2 finding fields during migration", () => {
    const v2Finding = {
      anchorId: "¶5",
      clause: "Liability",
      severity: "critical",
      category: "risk",
      finding: "Test",
      rationale: "Reason",
      negotiability: "high",
      customerData: true,
      escalateTo: ["privacy"],
      currentLanguage: "Original",
      suggestedLanguage: "Replacement",
      insertAfter: null,
    };
    const result = {
      findings: [v2Finding],
    };
    const migrated = migrateReviewResult(result) as { findings: Array<Record<string, unknown>> };
    const finding = migrated.findings[0]!;
    expect(finding.customerData).toBe(true);
    expect(finding.escalateTo).toEqual(["privacy"]);
  });

  it("handles null/undefined gracefully", () => {
    expect(migrateReviewResult(null)).toBeNull();
    expect(migrateReviewResult(undefined)).toBeUndefined();
  });

  it("passes through non-object values", () => {
    expect(migrateReviewResult("string")).toBe("string");
    expect(migrateReviewResult(42)).toBe(42);
  });
});

// ─── transformReviewResult ──────────────────────────────────────────────────
// Tests for the flat → strict transform layer (v2).

describe("transformReviewResult", () => {
  /** Build a flat review result as Claude's structured output would produce */
  function makeFlatResult(overrides: Record<string, unknown> = {}) {
    return {
      findings: [makeFlatReplacementFinding(), makeFlatMissingFinding(), makeFlatDeleteFinding()],
      ...overrides,
    };
  }

  /** Flat replacement finding */
  function makeFlatReplacementFinding(overrides: Record<string, unknown> = {}) {
    return {
      anchorId: "¶5",
      clause: "Indemnification (§5)",
      severity: "critical",
      category: "risk",
      finding: "Unlimited indemnification",
      rationale: "No cap on indemnity exposure",
      negotiability: "high",
      customerData: false,
      escalateTo: [],
      currentLanguage: "Vendor shall indemnify without limitation.",
      suggestedLanguage: "Vendor shall indemnify up to total fees paid.",
      insertAfter: "",
      ...overrides,
    };
  }

  /** Flat missing finding */
  function makeFlatMissingFinding(overrides: Record<string, unknown> = {}) {
    return {
      anchorId: "¶20",
      clause: "Limitation of Liability",
      severity: "notable",
      category: "missing",
      finding: "No limitation of liability",
      rationale: "Unlimited exposure without a cap",
      negotiability: "high",
      customerData: false,
      escalateTo: [],
      currentLanguage: "",
      suggestedLanguage: "Neither party's liability shall exceed fees paid in trailing 12 months.",
      insertAfter: "¶19",
      ...overrides,
    };
  }

  /** Flat delete finding */
  function makeFlatDeleteFinding(overrides: Record<string, unknown> = {}) {
    return {
      anchorId: "¶30",
      clause: "Non-Compete (§12)",
      severity: "notable",
      category: "delete",
      finding: "Overbroad non-compete",
      rationale: "Unenforceable in most jurisdictions",
      negotiability: "high",
      customerData: false,
      escalateTo: [],
      currentLanguage: "Provider shall not compete worldwide.",
      suggestedLanguage: "",
      insertAfter: "",
      ...overrides,
    };
  }

  it("transforms a flat result into a shape that passes strict Zod validation", () => {
    const flat = makeFlatResult();
    const transformed = transformReviewResult(asFlat(flat));
    const result = contractReviewResultSchema.safeParse(transformed);
    expect(result.success).toBe(true);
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

  it("sets suggestedLanguage to null for delete findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatDeleteFinding({ suggestedLanguage: "" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ suggestedLanguage: unknown }> };
    expect(transformed.findings[0]!.suggestedLanguage).toBeNull();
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

  it("preserves currentLanguage for delete findings", () => {
    const flat = makeFlatResult({
      findings: [makeFlatDeleteFinding({ currentLanguage: "Text to remove" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ currentLanguage: unknown }> };
    expect(transformed.findings[0]!.currentLanguage).toBe("Text to remove");
  });

  it("preserves clause field in transformed output", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ clause: "Liability (§7)" })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ clause: unknown }> };
    expect(transformed.findings[0]!.clause).toBe("Liability (§7)");
  });

  it("preserves customerData and escalateTo fields", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ customerData: true, escalateTo: ["privacy", "compliance"] })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ customerData: boolean; escalateTo: string[] }> };
    expect(transformed.findings[0]!.customerData).toBe(true);
    expect(transformed.findings[0]!.escalateTo).toEqual(["privacy", "compliance"]);
  });

  it("filters out invalid escalateTo tags", () => {
    const flat = makeFlatResult({
      findings: [makeFlatReplacementFinding({ escalateTo: ["legal", "marketing", "privacy"] })],
    });
    const transformed = transformReviewResult(asFlat(flat)) as { findings: Array<{ escalateTo: string[] }> };
    expect(transformed.findings[0]!.escalateTo).toEqual(["legal", "privacy"]);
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

  it("correctly transforms a mix of replacement + missing + delete findings", () => {
    const flat = makeFlatResult({
      findings: [
        makeFlatReplacementFinding({ category: "risk" }),
        makeFlatReplacementFinding({ category: "one_sided", anchorId: "¶8", clause: "IP (§8)" }),
        makeFlatMissingFinding(),
        makeFlatDeleteFinding(),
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
