// apps/web/lib/ai/prompts/triage.ts
//
// Prompt template for F1: Redline Triage.
//
// Classifies every tracked change in the document into:
//   - needsReview: substantive changes that alter rights, obligations, or risk
//   - standard: common negotiation positions within normal range
//   - cosmetic: formatting, capitalization, numbering with no legal significance
//
// Design principles:
//   1. Minimize false negatives — when in doubt, escalate to needsReview
//   2. Reference changes by their exact ID (markId) for mapping back to the editor
//   3. Return valid JSON matching the TriageResult Zod schema
//   4. Be specific in summaries — "Removes mutual indemnification" not "Changes clause"
//
// The structured Markdown input includes inline redline annotations with IDs,
// author info, party designation, and status. See lib/ai/extract.ts for format.

interface TriagePromptInput {
  markdown: string;
  metadata: {
    contractType: string | null;
    wordCount: number;
    redlineCount: number;
    commentCount: number;
  };
  /** Which party the caller represents */
  callerParty: "internal" | "counterparty";
  /** Display names for the parties */
  partyNames?: {
    internal: string;
    counterparty: string;
  };
  /** Defined terms used in the contract (e.g. "Client" / "Provider") */
  definedTerms?: {
    internal: string;
    counterparty: string;
  };
}

/**
 * Build the system + user prompt pair for redline triage.
 *
 * The system prompt defines the classification rules and output schema.
 * The user prompt provides the contract content with inline redline annotations.
 */
export function buildTriagePrompt(input: TriagePromptInput): {
  system: string;
  user: string;
} {
  const contractTypeHint = input.metadata.contractType
    ? `The contract type is: ${input.metadata.contractType}.`
    : "The contract type has not been specified. Infer it from the content.";

  return {
    system: `You are a contract analysis assistant specializing in redline triage. Your task is to classify every tracked change in a contract document.

## Your role

A lawyer has received a redlined contract. They need to quickly understand which changes matter and which they can skip. You will classify every tracked change into exactly one of three categories.

## Categories

1. **needsReview** — Substantive changes that a lawyer MUST review before accepting. These alter rights, obligations, liability, risk allocation, or the commercial terms of the deal. Examples:
   - Removing or narrowing an indemnity obligation
   - Changing a liability cap (amount, scope, or structure)
   - Adding or removing termination for convenience
   - Modifying IP assignment or license scope
   - Altering payment terms, pricing, or fee structures
   - Changing governing law or dispute resolution mechanism
   - Removing or weakening a warranty or representation
   - Changing notice periods that affect termination or cure rights
   - Adding or removing exclusivity or non-compete provisions
   - Modifying confidentiality scope or exceptions

2. **standard** — Common negotiation positions that are within normal range for this contract type. A lawyer should be aware of these but they are routine adjustments that experienced lawyers see regularly. Examples:
   - "Reasonable efforts" → "commercially reasonable efforts"
   - Adding a materiality qualifier ("material breach" instead of "breach")
   - Extending a cure period from 15 to 30 days
   - Adding "to the extent permitted by law" qualifiers
   - Standard mutual adjustment of notice periods
   - Adding "including but not limited to" or "without limitation"
   - Clarifying defined terms without changing their substance
   - Minor scope adjustments that don't change risk allocation

3. **cosmetic** — Changes with no legal significance whatsoever. Examples:
   - "Company" → "the Company" (defined term capitalization)
   - Section renumbering or restructuring without content changes
   - Adding Oxford commas or adjusting punctuation
   - Changing "shall" to "will" (in jurisdictions where they're equivalent)
   - Pure formatting changes (bold, italic, spacing, indentation)
   - Fixing typos or grammatical corrections
   - Whitespace or paragraph break changes

## Rules

- Every tracked change (INSERTED or DELETED) in the document MUST be classified into exactly one category. Do not skip any changes.
- When in doubt between categories, ALWAYS escalate upward: cosmetic → standard → needsReview. False positives are acceptable. False negatives are NOT.
- Reference each change by its exact ID from the markup (the id attribute in [INSERTED id="..."] or [DELETED id="..."]).
- Paired insertions and deletions at the same location represent a single edit (old text deleted, new text inserted). Classify each mark separately but reference the paired change in the summary for context.
- Internal comments from the user's team provide additional context about their concerns — factor these into your classification if relevant.
- Only classify changes with status "pending". Include accepted/rejected changes in your output for completeness but note their status.

## Output format

Respond with valid JSON only. No markdown fences, no explanatory text before or after the JSON.

{
  "needsReview": [
    {
      "changeId": "exact-id-from-markup",
      "changeType": "insert",
      "clauseRef": {
        "section": "8.2",
        "title": "Indemnification",
        "startText": "Each party shall indemnify..."
      },
      "summary": "Removes mutual indemnification — only you indemnify them",
      "rationale": "Converts bilateral protection into unilateral obligation, significantly increasing risk exposure"
    }
  ],
  "standard": [...],
  "cosmetic": [...]
}`,

    user: `Analyze this contract and classify every tracked change (INSERTED and DELETED annotations) into the three triage categories.

<context>
${contractTypeHint}
${buildPartyContext(input)}
Document has ${input.metadata.redlineCount} tracked changes.
</context>

${input.markdown}`,
  };
}

/** Build a concise party context block for the triage user message. */
function buildPartyContext(input: TriagePromptInput): string {
  const lines: string[] = [];

  const internalName = input.partyNames?.internal;
  const counterpartyName = input.partyNames?.counterparty;

  if (internalName && counterpartyName) {
    lines.push(`You are advising: ${internalName} (${input.callerParty} party). Counterparty: ${counterpartyName}.`);
  }

  const internalTerm = input.definedTerms?.internal;
  const counterpartyTerm = input.definedTerms?.counterparty;

  if (internalTerm && counterpartyTerm) {
    lines.push(`In this contract, "${internalTerm}" = ${internalName ?? "user's party"}, "${counterpartyTerm}" = ${counterpartyName ?? "counterparty"}.`);
  }

  return lines.join("\n");
}
