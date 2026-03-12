// apps/web/lib/ai/schemas.ts
//
// Zod schemas for AI analysis results. Each feature's output is validated
// against its schema before caching in Postgres and after reading from cache.
// This guarantees type safety across the full pipeline:
//   Claude API → validation → DB → frontend.
//
// Adding a new feature:
//   1. Define the result schema here
//   2. Add it to the aiResultSchemas registry at the bottom
//   3. Add the feature type to AI_FEATURE_TYPES in packages/db/src/schema/contract-ai-analyses.ts
//   4. Create a prompt template in apps/web/lib/ai/prompts/

import { z } from "zod";

// ─── Shared ─────────────────────────────────────────────────────────────────────

/**
 * Reference to a specific clause in the document. Used by all features to
 * anchor results back to the source text. The `startText` field enables
 * fuzzy-matching when section numbers are ambiguous or renumbered.
 */
const clauseRefSchema = z.object({
  /** Section number as it appears in the document, e.g. "8.2" */
  section: z.string(),
  /** Human-readable clause title, e.g. "Indemnification" */
  title: z.string(),
  /** First ~50 chars of the clause text — for anchoring when section numbers are ambiguous */
  startText: z.string(),
});

// ─── F1: Redline Triage ─────────────────────────────────────────────────────────

const triageItemSchema = z.object({
  /**
   * Maps to redline markId in the Tiptap document. This is the PRIMARY KEY
   * that links triage results back to specific redlines in the editor.
   * The extractor emits this as the `id` attribute in [INSERTED id="..."].
   */
  changeId: z.string(),
  changeType: z.enum(["insert", "delete"]),
  clauseRef: clauseRefSchema,
  /** One-line summary: what this change does (be specific, not generic) */
  summary: z.string(),
  /** Why this change belongs in this category (reference classification criteria) */
  rationale: z.string(),
});

export const triageResultSchema = z.object({
  needsReview: z.array(triageItemSchema),
  standard: z.array(triageItemSchema),
  cosmetic: z.array(triageItemSchema),
});
export type TriageResult = z.infer<typeof triageResultSchema>;

// ─── F2: Clause Risk Breakdown ──────────────────────────────────────────────────

const riskClauseSchema = z.object({
  clauseRef: clauseRefSchema,
  risk: z.enum(["high", "medium", "low"]),
  /** Plain-English summary of what the clause does */
  summary: z.string(),
  /** Why this risk level was assigned */
  rationale: z.string(),
  /** True if this clause is typical for this contract type */
  isStandard: z.boolean(),
});

export const riskResultSchema = z.object({
  /** AI-inferred contract type, e.g. "MSA", "NDA" */
  contractType: z.string(),
  clauses: z.array(riskClauseSchema),
});
export type RiskResult = z.infer<typeof riskResultSchema>;

// ─── F3: One-Sided Language ─────────────────────────────────────────────────────

const oneSidedItemSchema = z.object({
  clauseRef: clauseRefSchema,
  favouredParty: z.enum(["you", "counterparty"]),
  /** Concrete description of the asymmetry */
  asymmetry: z.string(),
  /** Suggested mutual alternative. null if asymmetry is intentional. */
  suggestedMutual: z.string().nullable(),
});

export const oneSidedResultSchema = z.object({
  items: z.array(oneSidedItemSchema),
});
export type OneSidedResult = z.infer<typeof oneSidedResultSchema>;

// ─── F4: Missing Clause Detection ───────────────────────────────────────────────

const missingClauseSchema = z.object({
  /** The type of clause that's missing, e.g. "Limitation of Liability" */
  clauseType: z.string(),
  importance: z.enum(["critical", "recommended", "optional"]),
  /** What this clause typically covers */
  description: z.string(),
  /** What could go wrong without it */
  risk: z.string(),
});

export const missingResultSchema = z.object({
  /** AI-inferred contract type */
  contractType: z.string(),
  missingClauses: z.array(missingClauseSchema),
});
export type MissingResult = z.infer<typeof missingResultSchema>;

// ─── F5: Plain English Translation ──────────────────────────────────────────────

export const translationResultSchema = z.object({
  originalText: z.string(),
  plainEnglish: z.string(),
  /** The practical implication: "This means if they breach, the most you can recover is..." */
  keyImplication: z.string(),
});
export type TranslationResult = z.infer<typeof translationResultSchema>;

// ─── F6: Obligation Extraction ──────────────────────────────────────────────────

const obligationSchema = z.object({
  clauseRef: clauseRefSchema,
  obligationType: z.enum([
    "payment",
    "compliance",
    "reporting",
    "deliverable",
    "notice",
    "termination",
    "other",
  ]),
  description: z.string(),
  /** Which party bears this obligation */
  party: z.enum(["you", "counterparty", "mutual"]),
  /** Human-readable deadline, e.g. "Within 30 days of request". null if none. */
  deadline: z.string().nullable(),
  /** Consequence of non-compliance, e.g. "Material breach". null if not stated. */
  consequence: z.string().nullable(),
  isRecurring: z.boolean(),
});

export const obligationsResultSchema = z.object({
  obligations: z.array(obligationSchema),
});
export type ObligationsResult = z.infer<typeof obligationsResultSchema>;

// ─── F7: Contradiction Detection ────────────────────────────────────────────────

const contradictionSchema = z.object({
  clauseA: clauseRefSchema,
  clauseB: clauseRefSchema,
  /** e.g. "Section 4.2 says X but Section 9.1 says Y" */
  description: z.string(),
  severity: z.enum(["material", "minor"]),
});

export const contradictionsResultSchema = z.object({
  contradictions: z.array(contradictionSchema),
});
export type ContradictionsResult = z.infer<typeof contradictionsResultSchema>;

// ─── F8: Contract Review (Combined Analysis) ───────────────────────────────
// Single-pass analysis that produces all findings for a plain document:
// risks, one-sided language, missing clauses, and pre-signing alerts.
//
// Uses a discriminated union on `category` so that each finding type has
// the correct required/null fields — invalid states are unrepresentable.
// Replacement findings MUST have currentLanguage + suggestedLanguage.
// Missing clause findings MUST have insertAfter + suggestedLanguage.

/** Common fields shared by all finding variants */
const reviewFindingBase = {
  /** Paragraph anchor from the extraction (e.g., "¶13") */
  anchorId: z.string(),
  severity: z.enum(["critical", "notable", "informational"]),
  /** One-line description of the issue */
  finding: z.string(),
  /** Why this matters — concrete impact */
  rationale: z.string(),
  /** What's normal for this contract type. null if not applicable. */
  marketStandard: z.string().nullable(),
  negotiability: z.enum(["high", "medium", "low", "none"]),
  /** Compromise position if primary suggestion is rejected. null if none. */
  fallbackLanguage: z.string().nullable(),
};

/**
 * Replacement finding — for existing clauses that need changes.
 * Categories: risk, one_sided, vague, consistency.
 * currentLanguage + suggestedLanguage are required; insertAfter must be null.
 */
const replacementFindingSchema = z.object({
  ...reviewFindingBase,
  category: z.enum(["risk", "one_sided", "vague", "consistency"]),
  /** Exact text from the document to be replaced */
  currentLanguage: z.string(),
  /** Suggested replacement text */
  suggestedLanguage: z.string(),
  /** Not applicable for replacement findings */
  insertAfter: z.null(),
});

/**
 * Missing clause finding — for clauses that should exist but don't.
 * currentLanguage must be null (nothing to replace); insertAfter is required.
 */
const missingClauseFindingSchema = z.object({
  ...reviewFindingBase,
  category: z.literal("missing"),
  /** No existing text for missing clauses */
  currentLanguage: z.null(),
  /** Suggested clause language to insert */
  suggestedLanguage: z.string(),
  /** Which ¶ anchor to insert the new clause after */
  insertAfter: z.string(),
});

/**
 * A review finding is either a replacement (existing clause needs changes)
 * or a missing clause (new clause should be added). The `category` field
 * discriminates between the two variants at parse time.
 */
export const reviewFindingSchema = z.discriminatedUnion("category", [
  replacementFindingSchema,
  missingClauseFindingSchema,
]);
export type ReviewFinding = z.infer<typeof reviewFindingSchema>;

const reviewAcceptableSchema = z.object({
  anchorId: z.string().describe("Paragraph anchor ID from the document, e.g. '¶13'. Must reference a real [¶N] marker."),
  /** Clause name / title */
  clause: z.string(),
  /** One-line summary of why it's acceptable */
  summary: z.string(),
});
export type ReviewAcceptable = z.infer<typeof reviewAcceptableSchema>;

const preSigningAlertSchema = z.object({
  /** null for document-level alerts (e.g. "document appears already executed") */
  anchorId: z.string().nullable(),
  alertType: z.enum([
    "blank_field",
    "missing_exhibit",
    "executed",
    "consistency",
  ]),
  description: z.string(),
});
export type PreSigningAlert = z.infer<typeof preSigningAlertSchema>;

export const contractReviewResultSchema = z.object({
  /** AI-inferred contract type */
  contractType: z.string(),
  /** Overall risk assessment */
  overallRisk: z.enum(["high", "medium", "low"]),
  /** 2-3 sentence executive summary */
  executiveSummary: z.string(),
  /** Pre-signing alerts (blank fields, missing exhibits, etc.) */
  preSigningAlerts: z.array(preSigningAlertSchema),
  /** Flagged findings sorted by severity (critical first) */
  findings: z.array(reviewFindingSchema),
  /** Clauses reviewed and found acceptable */
  acceptable: z.array(reviewAcceptableSchema),
});
export type ContractReviewResult = z.infer<typeof contractReviewResultSchema>;

// ─── Schema Registry ────────────────────────────────────────────────────────────
// Maps feature type keys to their Zod schemas. Used by:
//   - Pipeline: validate Claude output before caching
//   - Cache: validate stored results on read (defense against schema drift)
//   - Frontend: type-narrow results for rendering

export const aiResultSchemas = {
  triage: triageResultSchema,
  risk: riskResultSchema,
  one_sided: oneSidedResultSchema,
  missing: missingResultSchema,
  translation: translationResultSchema,
  obligations: obligationsResultSchema,
  contradictions: contradictionsResultSchema,
  review: contractReviewResultSchema,
} as const;

// ─── Flat Schemas for Structured Output ──────────────────────────────────────
//
// Anthropic's structured output API does not support `oneOf` or `anyOf` in JSON
// Schema. This means Zod discriminated unions and `.nullable()` fields cannot be
// converted directly via z.toJSONSchema().
//
// Solution: define "flat" Zod schemas that avoid these constructs. Claude fills
// out the flat form, then `transformReviewResult()` converts it back into the
// strict discriminated-union shape before Zod validation.
//
// Convention for nullable fields:
//   - Flat schema uses z.string() (always required)
//   - Claude outputs "" (empty string) when the value is not applicable
//   - Transform converts "" → null before strict Zod validation

/**
 * Flat version of a review finding — no discriminated union.
 * All fields are always present; category is a single flat enum.
 * Claude uses "" for fields that don't apply to the finding's category.
 */
const flatReviewFindingSchema = z.object({
  anchorId: z.string().describe("Paragraph anchor ID from the document, e.g. '¶13'. Must reference a real [¶N] marker."),
  severity: z.enum(["critical", "notable", "informational"]),
  finding: z.string(),
  rationale: z.string(),
  /** "" when not applicable */
  marketStandard: z.string(),
  negotiability: z.enum(["high", "medium", "low", "none"]),
  /** "" when no fallback */
  fallbackLanguage: z.string(),
  category: z.enum(["risk", "one_sided", "vague", "consistency", "missing"]),
  /** "" for missing-clause findings (no existing text to replace) */
  currentLanguage: z.string(),
  suggestedLanguage: z.string(),
  /** "" for replacement findings (no insertion point needed) */
  insertAfter: z.string().describe("Paragraph anchor to insert after for missing clause findings (e.g. '¶25'), or empty string for replacements"),
});

/** Flat pre-signing alert — anchorId is always a string ("" for doc-level). */
const flatPreSigningAlertSchema = z.object({
  anchorId: z.string().describe("Paragraph anchor ID (e.g. '¶13'), or empty string for document-level alerts"),
  alertType: z.enum(["blank_field", "missing_exhibit", "executed", "consistency"]),
  description: z.string(),
});

/** Flat review result — fed to Claude's structured output API. */
const flatContractReviewResultSchema = z.object({
  contractType: z.string(),
  overallRisk: z.enum(["high", "medium", "low"]),
  executiveSummary: z.string(),
  preSigningAlerts: z.array(flatPreSigningAlertSchema),
  findings: z.array(flatReviewFindingSchema),
  acceptable: z.array(reviewAcceptableSchema),
});

/**
 * Transform a flat review result (from Claude's structured output) into the
 * strict discriminated-union shape expected by `contractReviewResultSchema`.
 *
 * Conversions:
 *   - "" → null for nullable fields (marketStandard, fallbackLanguage, alert anchorId)
 *   - category "missing" → currentLanguage: null, insertAfter: string
 *   - other categories → currentLanguage: string, insertAfter: null
 */
export function transformReviewResult(
  flat: z.infer<typeof flatContractReviewResultSchema>,
): unknown {
  return {
    contractType: flat.contractType,
    overallRisk: flat.overallRisk,
    executiveSummary: flat.executiveSummary,
    preSigningAlerts: flat.preSigningAlerts.map((alert) => ({
      ...alert,
      anchorId: alert.anchorId === "" ? null : alert.anchorId,
    })),
    findings: flat.findings.map((f) => ({
      anchorId: f.anchorId,
      severity: f.severity,
      finding: f.finding,
      rationale: f.rationale,
      marketStandard: f.marketStandard === "" ? null : f.marketStandard,
      negotiability: f.negotiability,
      fallbackLanguage: f.fallbackLanguage === "" ? null : f.fallbackLanguage,
      category: f.category,
      suggestedLanguage: f.suggestedLanguage,
      currentLanguage: f.category === "missing" ? null : f.currentLanguage,
      insertAfter: f.category === "missing" ? f.insertAfter : null,
    })),
    acceptable: flat.acceptable,
  };
}

// ─── JSON Schema Registry (for structured outputs) ──────────────────────────
// Pre-computed JSON Schema representations of Zod schemas, used by the Claude
// beta API's `output_config.format` to grammar-constrain output. This guarantees
// valid JSON matching the schema — no retries needed for parse/validation failures.
//
// Only features that benefit from structured outputs need entries here.
// Features without entries fall back to the existing parse → validate → retry flow.
//
// Uses Zod 4's z.toJSONSchema() which produces JSON Schema 2020-12.
//
// IMPORTANT: Schemas here must NOT use `oneOf` or `anyOf` — Anthropic's grammar
// compiler rejects them. For complex schemas (discriminated unions, nullable
// fields), use a flat Zod schema and pair it with a transform function in the
// `aiStructuredOutputTransforms` registry below.

export const aiJsonSchemas: Partial<Record<keyof typeof aiResultSchemas, object>> = {
  triage: z.toJSONSchema(triageResultSchema),
  review: z.toJSONSchema(flatContractReviewResultSchema),
};

// ─── Transform Registry (flat → strict) ──────────────────────────────────────
// Maps feature types to their transform functions. When a feature has an entry
// here, the pipeline applies the transform AFTER JSON parse and BEFORE strict
// Zod validation. Features without transforms are validated directly.

export const aiStructuredOutputTransforms: Partial<
  Record<keyof typeof aiResultSchemas, (flat: unknown) => unknown>
> = {
  review: transformReviewResult as (flat: unknown) => unknown,
};
