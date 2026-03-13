// prompts/quick-scan.ts
//
// Haiku quick scan prompt — fired during .docx import to extract contract
// metadata: party names, contract type, risk level, executive summary,
// and top red flag headlines. Results cached on the contracts table for
// instant rendering when the AI Review tab opens.
//
// Input: Smart-extracted text (first 1500 chars + party-pattern matches
// from deeper in the document). See party-detection.ts for extraction logic.

export interface QuickScanPromptInput {
  /** Smart-extracted text from the contract (max ~3000 chars) */
  text: string;
  /** User's organization name for party matching */
  orgName: string;
  /** If regex already found the org name, pass it here as a hint */
  regexHint?: string;
}

// Static system prompt (~200 tokens). Cached by Anthropic after first use.
const SYSTEM_PROMPT = `You are a contract analysis assistant. Given the opening of a contract document, extract the key metadata. Be concise and precise.

Respond with JSON matching the provided schema. No markdown, no commentary.`;

export function buildQuickScanPrompt(input: QuickScanPromptInput): {
  system: string;
  user: string;
} {
  const contextLines = [
    `The uploading organization's name is: ${input.orgName}`,
  ];
  if (input.regexHint) {
    contextLines.push(
      `Our regex detected "${input.regexHint}" as the user's party in the preamble. Use this as a hint — confirm or correct it.`
    );
  }

  return {
    system: SYSTEM_PROMPT,
    user: `<contract_opening>
${input.text}
</contract_opening>

<context>
${contextLines.join("\n")}
</context>

Extract:
- userPartyName: the full legal entity name of the party that matches the uploading organization. CLEAN NAME ONLY — strip any parenthetical defined terms like ("Client"), trailing commas, and surrounding punctuation. Example: from 'Wise US Assets Inc. ("Service Organization"),' extract just "Wise US Assets Inc." If the contract uses a placeholder (e.g. "[CLIENT NAME]"), return empty string — do NOT return the placeholder.
- counterpartyName: the full legal entity name of the OTHER contracting party (not the uploading org). Same cleaning rules. If multiple counterparties exist (e.g. a parent and subsidiary), return the primary/first-named entity. If placeholder, return empty string.
- userDefinedTerm: the short defined term or abbreviation used throughout the contract to refer to the user's party (e.g. "Client", "Service Organization", "BAL", "WUA"). This is the label in parentheses after the entity name, NOT the entity name itself. Can be a role label ("Client"), an abbreviation ("BAL"), or a descriptor ("Service Organization"). Should always be identifiable even when the entity name is a placeholder.
- counterpartyDefinedTerm: the short defined term or abbreviation for the counterparty (e.g. "Provider", "Seller", "BRIL", "BAL"). Same rules — can be a role label, abbreviation, or descriptor. Not the entity name.
- contractType: the type of contract (e.g. "Master Services Agreement", "NDA", "Services Agreement").
- overallRisk: high, medium, or low.
- executiveSummary: 3-5 bullet points summarizing what this contract does.
- topRedFlags: up to 3 critical red flag headlines (one line each, no suggested language).

Important:
- The uploading organization's name may be informal or abbreviated. If no party name matches it literally, use context (who is the client/buyer vs. the provider/seller) to determine which party is the uploader.
- userPartyName and counterpartyName must be DIFFERENT entities. Never return the same name for both.
- Entity names and defined terms are separate things. "Wise US Assets Inc." is an entity name; "Service Organization" is a defined term. Never mix them.`,
  };
}
