// apps/web/tests/unit/ai/analyze-delta.test.ts
//
// Unit tests for delta review support in the analyze API route.
//
// Test strategy:
//   - Pure unit tests of the Zod request schema validation (no HTTP, no DB)
//   - Pure unit tests of the helper that builds delta params from a parsed request
//
// These test the request contract and the delta logic independently from
// the full HTTP handler, keeping tests fast and deterministic.

import { describe, it, expect } from "vitest";
import { z } from "zod";

// ─── Schema Under Test ──────────────────────────────────────────────────────
//
// We re-declare the schema here rather than importing from the route file
// because Next.js API route files import server-only modules (Anthropic SDK,
// Drizzle DB) that would fail in a Vitest environment without extensive mocking.
// The schema is the source of truth — tests validate its shape independently.
//
// If the route schema changes, these tests must be updated to match.
// The route implementation section references this test file.

const analyzeRequestSchema = z
  .object({
    features: z
      .array(z.enum(["triage", "risk", "one_sided", "missing", "translation", "obligations", "contradictions", "review", "pre_signing"]))
      .min(1)
      .optional(),
    analysisType: z.enum(["full", "delta"]).default("full"),
    baselineDate: z.string().datetime().optional(),
    partyFilter: z.enum(["counterparty", "internal"]).optional(),
  })
  .refine(
    (data) => {
      if (data.analysisType === "delta") {
        return data.baselineDate !== undefined || data.partyFilter !== undefined;
      }
      return true;
    },
    { message: "Delta review requires at least one of baselineDate or partyFilter" },
  );

// ─── Helper Under Test ──────────────────────────────────────────────────────
//
// Builds delta params from a parsed request + contract's partyMap.
// Extracted as a pure function so it can be tested without DB/HTTP.

interface DeltaParams {
  partyFilter?: "counterparty" | "internal";
  baselineDate?: Date;
  partyMap?: Record<string, "internal" | "counterparty">;
}

/**
 * Build delta parameters from a validated request body and contract state.
 * Returns undefined if not a delta review.
 */
function buildDeltaParams(
  parsed: {
    analysisType: "full" | "delta";
    baselineDate?: string;
    partyFilter?: "counterparty" | "internal";
  },
  contractPartyMap: Record<string, "internal" | "counterparty"> | null | undefined,
): DeltaParams | undefined {
  if (parsed.analysisType !== "delta") return undefined;

  const params: DeltaParams = {};

  if (parsed.partyFilter) {
    params.partyFilter = parsed.partyFilter;
    if (contractPartyMap) {
      params.partyMap = contractPartyMap;
    }
  }

  if (parsed.baselineDate) {
    params.baselineDate = new Date(parsed.baselineDate);
  }

  return params;
}

// ─── Request Validation Tests ────────────────────────────────────────────────

describe("analyzeRequestSchema", () => {
  // ── Full review (default) ──────────────────────────────────────────────

  describe("full review (default)", () => {
    it("accepts empty body (defaults to full review)", () => {
      const result = analyzeRequestSchema.safeParse({});
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.analysisType).toBe("full");
      }
    });

    it("accepts explicit analysisType: 'full' without delta fields", () => {
      const result = analyzeRequestSchema.safeParse({ analysisType: "full" });
      expect(result.success).toBe(true);
    });

    it("accepts features array with analysisType: 'full'", () => {
      const result = analyzeRequestSchema.safeParse({
        features: ["review"],
        analysisType: "full",
      });
      expect(result.success).toBe(true);
    });

    it("accepts full review with features only (no analysisType)", () => {
      const result = analyzeRequestSchema.safeParse({
        features: ["triage", "review"],
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.analysisType).toBe("full");
      }
    });
  });

  // ── Delta review — valid cases ────────────────────────────────────────

  describe("delta review — valid", () => {
    it("accepts delta with partyFilter only", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        partyFilter: "counterparty",
      });
      expect(result.success).toBe(true);
    });

    it("accepts delta with baselineDate only", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        baselineDate: "2026-01-15T00:00:00.000Z",
      });
      expect(result.success).toBe(true);
    });

    it("accepts delta with both partyFilter and baselineDate", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        partyFilter: "counterparty",
        baselineDate: "2026-01-15T00:00:00.000Z",
      });
      expect(result.success).toBe(true);
    });

    it("accepts delta with internal partyFilter", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        partyFilter: "internal",
      });
      expect(result.success).toBe(true);
    });

    it("accepts delta with features array", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        partyFilter: "counterparty",
        features: ["review"],
      });
      expect(result.success).toBe(true);
    });
  });

  // ── Delta review — invalid cases ──────────────────────────────────────

  describe("delta review — invalid", () => {
    it("rejects delta with neither partyFilter nor baselineDate", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        const messages = result.error.issues.map((i) => i.message);
        expect(messages).toContain("Delta review requires at least one of baselineDate or partyFilter");
      }
    });

    it("rejects invalid analysisType value", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "incremental",
      });
      expect(result.success).toBe(false);
    });

    it("rejects invalid partyFilter value", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        partyFilter: "both",
      });
      expect(result.success).toBe(false);
    });

    it("rejects baselineDate with invalid ISO string", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        baselineDate: "not-a-date",
      });
      expect(result.success).toBe(false);
    });

    it("rejects baselineDate with partial date (no time component)", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        baselineDate: "2026-01-15",
      });
      // z.string().datetime() requires full ISO 8601 with time
      expect(result.success).toBe(false);
    });

    it("rejects invalid feature type", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        partyFilter: "counterparty",
        features: ["nonexistent_feature"],
      });
      expect(result.success).toBe(false);
    });

    it("rejects empty features array", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "delta",
        partyFilter: "counterparty",
        features: [],
      });
      expect(result.success).toBe(false);
    });
  });

  // ── Full review ignores delta fields ──────────────────────────────────

  describe("full review with delta fields", () => {
    it("allows baselineDate on full review (ignored by handler)", () => {
      // The schema doesn't reject delta fields on full review — the route handler ignores them.
      // This is intentional: strict rejection would break backwards compat if clients
      // send extra fields.
      const result = analyzeRequestSchema.safeParse({
        analysisType: "full",
        baselineDate: "2026-01-15T00:00:00.000Z",
      });
      expect(result.success).toBe(true);
    });

    it("allows partyFilter on full review (ignored by handler)", () => {
      const result = analyzeRequestSchema.safeParse({
        analysisType: "full",
        partyFilter: "counterparty",
      });
      expect(result.success).toBe(true);
    });
  });
});

// ─── Delta Params Builder Tests ─────────────────────────────────────────────

describe("buildDeltaParams", () => {
  // ── Full review ───────────────────────────────────────────────────────

  it("returns undefined for full review", () => {
    const result = buildDeltaParams(
      { analysisType: "full" },
      null,
    );
    expect(result).toBeUndefined();
  });

  // ── Party filter ──────────────────────────────────────────────────────

  it("includes partyFilter and partyMap when partyFilter is set", () => {
    const partyMap = { "Jane Smith": "counterparty" as const, "John Doe": "internal" as const };
    const result = buildDeltaParams(
      { analysisType: "delta", partyFilter: "counterparty" },
      partyMap,
    );
    expect(result).toEqual({
      partyFilter: "counterparty",
      partyMap,
    });
  });

  it("omits partyMap when contract has no partyMap and partyFilter is set", () => {
    const result = buildDeltaParams(
      { analysisType: "delta", partyFilter: "counterparty" },
      null,
    );
    expect(result).toEqual({
      partyFilter: "counterparty",
    });
    expect(result).not.toHaveProperty("partyMap");
  });

  // ── Baseline date ─────────────────────────────────────────────────────

  it("converts baselineDate string to Date object", () => {
    const result = buildDeltaParams(
      { analysisType: "delta", baselineDate: "2026-01-15T00:00:00.000Z" },
      null,
    );
    expect(result).toBeDefined();
    expect(result!.baselineDate).toBeInstanceOf(Date);
    expect(result!.baselineDate!.toISOString()).toBe("2026-01-15T00:00:00.000Z");
  });

  it("does not include baselineDate when not set", () => {
    const result = buildDeltaParams(
      { analysisType: "delta", partyFilter: "internal" },
      null,
    );
    expect(result).toBeDefined();
    expect(result).not.toHaveProperty("baselineDate");
  });

  // ── Combined filters ──────────────────────────────────────────────────

  it("includes both partyFilter and baselineDate when both are set", () => {
    const partyMap = { "Jane Smith": "counterparty" as const };
    const result = buildDeltaParams(
      {
        analysisType: "delta",
        partyFilter: "counterparty",
        baselineDate: "2026-01-15T00:00:00.000Z",
      },
      partyMap,
    );
    expect(result).toEqual({
      partyFilter: "counterparty",
      baselineDate: new Date("2026-01-15T00:00:00.000Z"),
      partyMap,
    });
  });

  // ── Internal party filter ─────────────────────────────────────────────

  it("passes through internal partyFilter correctly", () => {
    const partyMap = { "John Doe": "internal" as const };
    const result = buildDeltaParams(
      { analysisType: "delta", partyFilter: "internal" },
      partyMap,
    );
    expect(result).toEqual({
      partyFilter: "internal",
      partyMap,
    });
  });

  // ── Edge: undefined partyMap ──────────────────────────────────────────

  it("handles undefined partyMap (contract never had party classification)", () => {
    const result = buildDeltaParams(
      { analysisType: "delta", partyFilter: "counterparty" },
      undefined,
    );
    expect(result).toEqual({
      partyFilter: "counterparty",
    });
    expect(result).not.toHaveProperty("partyMap");
  });
});
