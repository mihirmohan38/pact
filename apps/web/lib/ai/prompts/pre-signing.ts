// prompts/pre-signing.ts
//
// Haiku pre-signing checks prompt — factual document inspection, not legal
// analysis. Manually triggered by the user to verify execution readiness.
// Checks for blank fields, missing exhibits, execution status, and
// internal consistency issues.
//
// Uses Haiku because 3 of 4 tasks (blank fields, missing exhibits, execution
// status) are pattern matching. Time-to-first-alert: ~3-5s (vs ~10-15s Sonnet).

export interface PreSigningPromptInput {
  /** Full ¶-anchored contract markdown */
  markdown: string;
  metadata: { wordCount: number; clauseCount: number };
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

// Static system prompt (~400 tokens). Cached by Anthropic after first use.
const SYSTEM_PROMPT = `You are a contract pre-signing checklist specialist. Your task is to inspect a contract document for factual issues that must be resolved before execution. This is NOT legal analysis — it is document inspection.

The contract has paragraph anchors ([¶1], [¶2], etc.). Reference these in output.

Check for:

1. **Blank fields**: Placeholders like "$___", "TBD", "[amount]", "[date]", "____", "[Party Name]". Any field clearly meant to be filled in but left empty.

2. **Missing exhibits**: Schedules, exhibits, appendices, or attachments referenced in the body ("as set forth in Exhibit A", "per Schedule 1") but not included in the document.

3. **Execution status**: Signs the document has already been signed or executed (signature lines filled, dates in signature blocks, "EXECUTED" watermarks, countersigned references).

4. **Internal consistency**: Definition mismatches (term defined one way, used differently elsewhere), cross-reference errors (referencing wrong section numbers), section numbering gaps or duplicates.

Respond with JSON matching the provided schema. No markdown, no commentary.`;

export function buildPreSigningPrompt(input: PreSigningPromptInput): {
  system: string;
  user: string;
} {
  const partyLine = input.partyNames?.internal && input.partyNames?.counterparty
    ? `\nParties: ${input.partyNames.internal} / ${input.partyNames.counterparty}.`
    : "";
  const termLine = input.definedTerms?.internal && input.definedTerms?.counterparty
    ? `\nDefined terms: "${input.definedTerms.internal}" = ${input.partyNames?.internal ?? "user's party"}, "${input.definedTerms.counterparty}" = ${input.partyNames?.counterparty ?? "counterparty"}.`
    : "";

  return {
    system: SYSTEM_PROMPT,
    user: `<contract>
${input.markdown}
</contract>

<context>
Document statistics: ${input.metadata.wordCount} words, ${input.metadata.clauseCount} clauses.${partyLine}${termLine}
</context>

Inspect this contract for pre-signing issues. Report any blank fields, missing exhibits, execution indicators, and internal consistency problems. Reference paragraph anchors where applicable.`,
  };
}
