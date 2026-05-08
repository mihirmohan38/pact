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

// ─── Delta Review ───────────────────────────────────────────────────────────────

/**
 * Change summary — stored on delta analysis rows.
 * Captures the scope of changes between the baseline and current version
 * so the UI can display "X redlines added, Y comments, Z words changed".
 */
export const changeSummarySchema = z.object({
  redlinesAdded: z.number().int().nonnegative(),
  commentsAdded: z.number().int().nonnegative(),
  wordsChanged: z.number().int().nonnegative(),
});

export type ChangeSummary = z.infer<typeof changeSummarySchema>;

/**
 * Party map — stored on contracts table.
 * Maps party display names (e.g. "Acme Corp") to their role in the contract.
 * Used by delta review to scope findings to a specific party's changes.
 */
export const partyMapSchema = z.record(
  z.string(),
  z.enum(["internal", "counterparty"]),
);

export type PartyMap = z.infer<typeof partyMapSchema>;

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

// ─── Quick Scan (Haiku) ──────────────────────────────────────────────────────
// Fast metadata extraction fired during .docx import. Produces party names,
// contract type, risk level, executive summary, and top red flag headlines.
// Stored as JSONB on the contracts table (not in ai_analyses).

export const quickScanResultSchema = z.object({
  /** The user's party name as identified in the contract. Empty string if unknown. */
  userPartyName: z.string(),
  /** The counterparty's name as identified in the contract. Empty string if unknown. */
  counterpartyName: z.string(),
  /** How the user's party is referred to in the contract (e.g. "Client", "Buyer"). Empty string if unknown. */
  userDefinedTerm: z.string(),
  /** How the counterparty is referred to in the contract (e.g. "Coinbase", "Provider"). Empty string if unknown. */
  counterpartyDefinedTerm: z.string(),
  /** AI-detected contract type, e.g. "Prime Brokerage Agreement" */
  contractType: z.string(),
  /** Overall risk assessment */
  overallRisk: z.enum(["high", "medium", "low"]),
  /** 3-5 bullet executive summary for instant orientation */
  executiveSummary: z.array(z.string()).min(1).max(5),
  /** Top 3 critical red flag headlines (one line each) */
  topRedFlags: z.array(z.string()).max(3),
});
export type QuickScanResult = z.infer<typeof quickScanResultSchema>;

// ─── F9: Pre-Signing Checks (Haiku) ─────────────────────────────────────────
// Separate from review — factual document inspection, not legal analysis.
// Manually triggered by the user. Uses Haiku for speed (~3-5s).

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

export const preSigningResultSchema = z.object({
  alerts: z.array(preSigningAlertSchema),
});
export type PreSigningResult = z.infer<typeof preSigningResultSchema>;

// ─── F8: Contract Review (Deep Analysis) ────────────────────────────────────
// Single-pass fintech-focused analysis that produces clause-by-clause
// findings: risks, one-sided language, vague terms, consistency issues,
// missing clauses, and clauses to delete.
//
// v2 changes:
//   - Returns ONLY findings[] — no contractType, overallRisk, executiveSummary
//     (provided by quick scan), no acceptable[] (derived client-side).
//   - Added: `delete` category, `customerData` flag, `escalateTo` team tags.
//   - Removed: `marketStandard`, `fallbackLanguage` (benchmarks baked into
//     prompt; fallback is a future on-demand feature).
//   - preSigningAlerts removed (separate feature).
//   - `clause` field for human-readable clause names in walkthrough UI.
//
// Uses a discriminated union on `category` so that each finding type has
// the correct required/null fields — invalid states are unrepresentable.
//   - Replace: currentLanguage + suggestedLanguage required
//   - Missing: insertAfter + suggestedLanguage required, currentLanguage null
//   - Delete: currentLanguage required, suggestedLanguage null

/** Controlled set of team tags for cross-team escalation */
const escalateToSchema = z.array(
  z.enum([
    "legal",
    "privacy",
    "compliance",
    "fincrime",
    "finance",
    "engineering",
    "security",
    "commercial",
  ]),
);
export type EscalateToTag = z.infer<typeof escalateToSchema>[number];

/** Common fields shared by all finding variants */
const reviewFindingBase = {
  /** Paragraph anchor from the extraction (e.g., "¶13") */
  anchorId: z.string(),
  /** Human-readable clause name (e.g., "Limitation of Liability (§7)") */
  clause: z.string(),
  severity: z.enum(["critical", "notable", "informational"]),
  /** One-line description of the issue */
  finding: z.string(),
  /** Why this matters — concrete impact, negotiation context, exposure details */
  rationale: z.string(),
  negotiability: z.enum(["high", "medium", "low", "none"]),
  /** True when finding involves customer/personal data */
  customerData: z.boolean(),
  /** Teams needing specialist review */
  escalateTo: escalateToSchema,
  /**
   * UUID of the redline or comment mark this finding references.
   * Post-processed after Claude returns — Claude doesn't know mark UUIDs.
   * Null for findings that don't map to a specific mark (e.g. missing clauses).
   */
  linkedMarkId: z.string().nullable().default(null),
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
 * Delete finding — for clauses that should be removed entirely.
 * currentLanguage is required (text to delete); suggestedLanguage must be null.
 */
const deleteFindingSchema = z.object({
  ...reviewFindingBase,
  category: z.literal("delete"),
  /** Exact text to be removed from the document */
  currentLanguage: z.string(),
  /** Not applicable for delete findings */
  suggestedLanguage: z.null(),
  /** Not applicable for delete findings */
  insertAfter: z.null(),
});

/**
 * A review finding is one of three actions:
 *   - Replace: existing clause needs changes (risk, one_sided, vague, consistency)
 *   - Missing: new clause should be added
 *   - Delete: clause should be removed
 * The `category` field discriminates between variants at parse time.
 */
export const reviewFindingSchema = z.discriminatedUnion("category", [
  replacementFindingSchema,
  missingClauseFindingSchema,
  deleteFindingSchema,
]);
export type ReviewFinding = z.infer<typeof reviewFindingSchema>;

/**
 * v2 review result: findings only.
 * contractType, overallRisk, executiveSummary → provided by quick scan.
 * acceptable → derived client-side (any anchored paragraph NOT in a finding).
 */
export const contractReviewResultSchema = z.object({
  /** Flagged findings sorted by severity (critical first) */
  findings: z.array(reviewFindingSchema),
});
export type ContractReviewResult = z.infer<typeof contractReviewResultSchema>;

/**
 * Migrates cached review results from v1 format to v2.
 *
 * Strips fields that are no longer part of the review result schema:
 *   - preSigningAlerts (moved to separate feature in v2)
 *   - contractType, overallRisk, executiveSummary (moved to quick scan)
 *   - acceptable (derived client-side in v2)
 *
 * Also migrates v1 findings: strips `marketStandard` and `fallbackLanguage`,
 * adds default `customerData: false` and `escalateTo: []`.
 *
 * Called in the cache read path.
 */
export function migrateReviewResult(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;

  const obj = raw as Record<string, unknown>;

  // Strip top-level fields removed in v2
  const {
    preSigningAlerts: _pre,
    contractType: _ct,
    overallRisk: _or,
    executiveSummary: _es,
    acceptable: _acc,
    ...rest
  } = obj;
  void _pre; void _ct; void _or; void _es; void _acc;

  // Migrate findings if present
  if (Array.isArray(rest.findings)) {
    rest.findings = rest.findings.map((f: unknown) => {
      if (!f || typeof f !== "object") return f;
      const finding = f as Record<string, unknown>;
      const {
        marketStandard: _ms,
        fallbackLanguage: _fl,
        ...findingRest
      } = finding;
      void _ms; void _fl;

      // Add v2 fields with defaults if missing
      if (!("customerData" in findingRest)) {
        findingRest.customerData = false;
      }
      if (!("escalateTo" in findingRest)) {
        findingRest.escalateTo = [];
      }
      if (!("linkedMarkId" in findingRest)) {
        findingRest.linkedMarkId = null;
      }

      return findingRest;
    });
  }

  return rest;
}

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
  pre_signing: preSigningResultSchema,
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
  clause: z.string().describe("Human-readable clause name, e.g. 'Limitation of Liability (§7)'"),
  severity: z.enum(["critical", "notable", "informational"]),
  finding: z.string(),
  rationale: z.string().describe("Why this matters — concrete impact, negotiation context, exposure details"),
  negotiability: z.enum(["high", "medium", "low", "none"]),
  customerData: z.boolean().describe("True when finding involves customer or personal data"),
  escalateTo: z.array(z.string()).describe("Team tags needing specialist review. Valid: legal, privacy, compliance, fincrime, finance, engineering, security, commercial. Empty array if none."),
  category: z.enum(["risk", "one_sided", "vague", "consistency", "missing", "delete"]),
  /** "" for missing-clause and delete findings (no existing text to replace for missing; text in currentLanguage for delete) */
  currentLanguage: z.string().describe("Exact quote from document. Required for replace/delete. Empty string for missing."),
  /** "" for delete findings (nothing to suggest) */
  suggestedLanguage: z.string().describe("Replacement or new clause text. Required for replace/missing. Empty string for delete."),
  /** "" for replacement and delete findings (no insertion point needed) */
  insertAfter: z.string().describe("Paragraph anchor to insert after for missing clause findings (e.g. '¶25'), or empty string for replacements/deletes"),
});

/** Flat pre-signing alert — anchorId is always a string ("" for doc-level). */
const flatPreSigningAlertSchema = z.object({
  anchorId: z.string().describe("Paragraph anchor ID (e.g. '¶13'), or empty string for document-level alerts"),
  alertType: z.enum(["blank_field", "missing_exhibit", "executed", "consistency"]),
  description: z.string(),
});

/**
 * Flat review result — fed to Claude's structured output API.
 * v2: findings only. No contractType, overallRisk, executiveSummary, acceptable.
 */
const flatContractReviewResultSchema = z.object({
  findings: z.array(flatReviewFindingSchema),
});

/** Flat pre-signing result — fed to Claude's structured output API. */
const flatPreSigningResultSchema = z.object({
  alerts: z.array(flatPreSigningAlertSchema),
});

/**
 * Transform a flat review result (from Claude's structured output) into the
 * strict discriminated-union shape expected by `contractReviewResultSchema`.
 *
 * Conversions:
 *   - category "missing" → currentLanguage: null, insertAfter: string, suggestedLanguage: string
 *   - category "delete"  → suggestedLanguage: null, insertAfter: null, currentLanguage: string
 *   - other categories   → currentLanguage: string, insertAfter: null, suggestedLanguage: string
 *   - escalateTo: validated against known tags, unknowns filtered out
 */
export function transformReviewResult(
  flat: z.infer<typeof flatContractReviewResultSchema>,
): unknown {
  const validTags = new Set([
    "legal", "privacy", "compliance", "fincrime",
    "finance", "engineering", "security", "commercial",
  ]);

  return {
    findings: flat.findings.map((f) => ({
      anchorId: f.anchorId,
      clause: f.clause,
      severity: f.severity,
      finding: f.finding,
      rationale: f.rationale,
      negotiability: f.negotiability,
      customerData: f.customerData,
      escalateTo: (f.escalateTo ?? []).filter((t) => validTags.has(t)),
      category: f.category,
      currentLanguage: f.category === "missing" ? null : f.currentLanguage,
      suggestedLanguage: f.category === "delete" ? null : f.suggestedLanguage,
      insertAfter: f.category === "missing" ? f.insertAfter : null,
      // Post-processed field — Claude doesn't produce this; defaults to null.
      // Populated later by delta review linking logic.
      linkedMarkId: null,
    })),
  };
}

/**
 * Transform a flat pre-signing result — converts "" anchorId to null.
 */
export function transformPreSigningResult(
  flat: z.infer<typeof flatPreSigningResultSchema>,
): unknown {
  return {
    alerts: flat.alerts.map((alert) => ({
      ...alert,
      anchorId: alert.anchorId === "" ? null : alert.anchorId,
    })),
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
  pre_signing: z.toJSONSchema(flatPreSigningResultSchema),
};

// ─── Transform Registry (flat → strict) ──────────────────────────────────────
// Maps feature types to their transform functions. When a feature has an entry
// here, the pipeline applies the transform AFTER JSON parse and BEFORE strict
// Zod validation. Features without transforms are validated directly.

export const aiStructuredOutputTransforms: Partial<
  Record<keyof typeof aiResultSchemas, (flat: unknown) => unknown>
> = {
  review: transformReviewResult as (flat: unknown) => unknown,
  pre_signing: transformPreSigningResult as (flat: unknown) => unknown,
};
