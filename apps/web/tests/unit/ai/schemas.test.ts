// apps/web/tests/unit/ai/schemas.test.ts
//
// Unit tests for AI result Zod schemas.
// Verifies that valid Claude outputs parse correctly and invalid outputs
// are rejected — critical for catching prompt output changes early.

import { describe, it, expect } from "vitest";
import {
  triageResultSchema,
  riskResultSchema,
  oneSidedResultSchema,
  missingResultSchema,
  translationResultSchema,
  obligationsResultSchema,
  contradictionsResultSchema,
  aiResultSchemas,
} from "../../../lib/ai/schemas";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const validClauseRef = {
  section: "8.2",
  title: "Indemnification",
  startText: "Each party shall indemnify and hold harmless...",
};

// ─── F1: Triage ───────────────────────────────────────────────────────────────

describe("triageResultSchema", () => {
  const validItem = {
    changeId: "abc-123",
    changeType: "insert" as const,
    clauseRef: validClauseRef,
    summary: "Adds termination for convenience",
    rationale: "Substantive change to termination rights",
  };

  it("accepts a valid triage result", () => {
    const result = triageResultSchema.safeParse({
      needsReview: [validItem],
      standard: [],
      cosmetic: [],
    });
    expect(result.success).toBe(true);
  });

  it("accepts empty arrays for all categories", () => {
    const result = triageResultSchema.safeParse({
      needsReview: [],
      standard: [],
      cosmetic: [],
    });
    expect(result.success).toBe(true);
  });

  it("accepts multiple items per category", () => {
    const result = triageResultSchema.safeParse({
      needsReview: [validItem, { ...validItem, changeId: "def-456" }],
      standard: [{ ...validItem, changeId: "ghi-789", changeType: "delete" }],
      cosmetic: [{ ...validItem, changeId: "jkl-012" }],
    });
    expect(result.success).toBe(true);
  });

  it("rejects missing needsReview field", () => {
    const result = triageResultSchema.safeParse({
      standard: [],
      cosmetic: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid changeType", () => {
    const result = triageResultSchema.safeParse({
      needsReview: [{ ...validItem, changeType: "modify" }],
      standard: [],
      cosmetic: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing changeId", () => {
    const { changeId: _, ...noId } = validItem;
    const result = triageResultSchema.safeParse({
      needsReview: [noId],
      standard: [],
      cosmetic: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing clauseRef fields", () => {
    const result = triageResultSchema.safeParse({
      needsReview: [
        {
          ...validItem,
          clauseRef: { section: "8.2" }, // missing title and startText
        },
      ],
      standard: [],
      cosmetic: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-array values for categories", () => {
    const result = triageResultSchema.safeParse({
      needsReview: "not an array",
      standard: [],
      cosmetic: [],
    });
    expect(result.success).toBe(false);
  });
});

// ─── F2: Clause Risk ──────────────────────────────────────────────────────────

describe("riskResultSchema", () => {
  it("accepts a valid risk result", () => {
    const result = riskResultSchema.safeParse({
      contractType: "MSA",
      clauses: [
        {
          clauseRef: validClauseRef,
          risk: "high",
          summary: "Unlimited liability for all claims",
          rationale: "No cap on liability is unusual for MSAs",
          isStandard: false,
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts empty clauses array", () => {
    const result = riskResultSchema.safeParse({
      contractType: "NDA",
      clauses: [],
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid risk level", () => {
    const result = riskResultSchema.safeParse({
      contractType: "MSA",
      clauses: [
        {
          clauseRef: validClauseRef,
          risk: "critical",
          summary: "test",
          rationale: "test",
          isStandard: false,
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing contractType", () => {
    const result = riskResultSchema.safeParse({ clauses: [] });
    expect(result.success).toBe(false);
  });
});

// ─── F3: One-Sided Language ───────────────────────────────────────────────────

describe("oneSidedResultSchema", () => {
  it("accepts items with null suggestedMutual", () => {
    const result = oneSidedResultSchema.safeParse({
      items: [
        {
          clauseRef: validClauseRef,
          favouredParty: "counterparty",
          asymmetry: "Indemnity is unilateral",
          suggestedMutual: null,
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts items with suggestedMutual text", () => {
    const result = oneSidedResultSchema.safeParse({
      items: [
        {
          clauseRef: validClauseRef,
          favouredParty: "you",
          asymmetry: "Only you have termination rights",
          suggestedMutual: "Either party may terminate with 30 days notice",
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid favouredParty", () => {
    const result = oneSidedResultSchema.safeParse({
      items: [
        {
          clauseRef: validClauseRef,
          favouredParty: "neither",
          asymmetry: "test",
          suggestedMutual: null,
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});

// ─── F4: Missing Clauses ──────────────────────────────────────────────────────

describe("missingResultSchema", () => {
  it("accepts valid missing clause result", () => {
    const result = missingResultSchema.safeParse({
      contractType: "NDA",
      missingClauses: [
        {
          clauseType: "Non-Solicitation",
          importance: "recommended",
          description: "Prevents poaching employees",
          risk: "Counterparty could hire your key staff",
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts all importance levels", () => {
    for (const importance of ["critical", "recommended", "optional"]) {
      const result = missingResultSchema.safeParse({
        contractType: "MSA",
        missingClauses: [
          {
            clauseType: "Test",
            importance,
            description: "test",
            risk: "test",
          },
        ],
      });
      expect(result.success).toBe(true);
    }
  });
});

// ─── F5: Translation ──────────────────────────────────────────────────────────

describe("translationResultSchema", () => {
  it("accepts valid translation", () => {
    const result = translationResultSchema.safeParse({
      originalText: "The Indemnifying Party shall...",
      plainEnglish: "If something goes wrong, you have to pay for it",
      keyImplication: "This means you're on the hook for all legal costs",
    });
    expect(result.success).toBe(true);
  });

  it("rejects missing keyImplication", () => {
    const result = translationResultSchema.safeParse({
      originalText: "test",
      plainEnglish: "test",
    });
    expect(result.success).toBe(false);
  });
});

// ─── F6: Obligations ─────────────────────────────────────────────────────────

describe("obligationsResultSchema", () => {
  it("accepts valid obligations", () => {
    const result = obligationsResultSchema.safeParse({
      obligations: [
        {
          clauseRef: validClauseRef,
          obligationType: "payment",
          description: "Net-30 payment on all invoices",
          party: "you",
          deadline: "Within 30 days of invoice date",
          consequence: "Late fee of 1.5% per month",
          isRecurring: true,
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts null deadline and consequence", () => {
    const result = obligationsResultSchema.safeParse({
      obligations: [
        {
          clauseRef: validClauseRef,
          obligationType: "compliance",
          description: "Maintain AML program",
          party: "mutual",
          deadline: null,
          consequence: null,
          isRecurring: true,
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts all obligation types", () => {
    const types = [
      "payment",
      "compliance",
      "reporting",
      "deliverable",
      "notice",
      "termination",
      "other",
    ];
    for (const type of types) {
      const result = obligationsResultSchema.safeParse({
        obligations: [
          {
            clauseRef: validClauseRef,
            obligationType: type,
            description: "test",
            party: "you",
            deadline: null,
            consequence: null,
            isRecurring: false,
          },
        ],
      });
      expect(result.success).toBe(true);
    }
  });
});

// ─── F7: Contradictions ──────────────────────────────────────────────────────

describe("contradictionsResultSchema", () => {
  it("accepts valid contradictions", () => {
    const result = contradictionsResultSchema.safeParse({
      contradictions: [
        {
          clauseA: validClauseRef,
          clauseB: { ...validClauseRef, section: "9.1", title: "Termination" },
          description:
            "Section 4.2 says 30 days notice but Section 9.1 says immediate",
          severity: "material",
        },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts empty contradictions array", () => {
    const result = contradictionsResultSchema.safeParse({
      contradictions: [],
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid severity", () => {
    const result = contradictionsResultSchema.safeParse({
      contradictions: [
        {
          clauseA: validClauseRef,
          clauseB: validClauseRef,
          description: "test",
          severity: "critical",
        },
      ],
    });
    expect(result.success).toBe(false);
  });
});

// ─── Schema Registry ─────────────────────────────────────────────────────────

describe("aiResultSchemas registry", () => {
  it("has an entry for every feature type", () => {
    const expectedKeys = [
      "triage",
      "risk",
      "one_sided",
      "missing",
      "translation",
      "obligations",
      "contradictions",
      "review",
      "pre_signing",
    ];
    expect(Object.keys(aiResultSchemas).sort()).toEqual(expectedKeys.sort());
  });

  it("every entry is a Zod schema with safeParse", () => {
    for (const [, schema] of Object.entries(aiResultSchemas)) {
      expect(typeof schema.safeParse).toBe("function");
    }
  });
});
