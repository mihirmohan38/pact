// quick-scan.ts
//
// Runs the Haiku quick scan — a lightweight Claude call that extracts
// contract metadata during .docx import. Fire-and-forget: the import
// response returns immediately, this runs in the background.
//
// Separate from the main pipeline because:
//   1. Uses its own model config (QUICK_SCAN_MODEL, not AI_MODELS)
//   2. Not cached in contract_ai_analyses (stored on contracts.quick_scan JSONB)
//   3. Doesn't need the full pipeline orchestration (no parallel features)

import Anthropic from "@anthropic-ai/sdk";
import { quickScanResultSchema, type QuickScanResult } from "./schemas";
import { QUICK_SCAN_MODEL, QUICK_SCAN_MAX_TOKENS } from "./config";
import { buildQuickScanPrompt } from "./prompts/quick-scan";

// Lazy singleton — shared with the main pipeline
let _client: Anthropic | null = null;
function getClient(): Anthropic {
  if (!_client) {
    _client = new Anthropic();
  }
  return _client;
}

/**
 * Run a Haiku quick scan on the given text and return the validated result.
 *
 * Uses structured output (JSON schema grammar constraint) to guarantee
 * valid output — no retry loop needed.
 *
 * @param regexHint — If regex already found the org name in the preamble,
 *   pass it here so the prompt can tell Haiku "we think this is the user's org".
 *
 * Throws on API error, timeout, or schema validation failure. The caller
 * (import route) catches and logs these as non-blocking warnings.
 */
export async function runQuickScan(
  text: string,
  orgName: string,
  regexHint?: string
): Promise<QuickScanResult> {
  const client = getClient();
  const prompt = buildQuickScanPrompt({
    text,
    orgName,
    ...(regexHint ? { regexHint } : {}),
  });

  // Anthropic structured outputs require additionalProperties: false on all
  // objects. Nullable fields use empty string sentinels (converted after parse).
  const jsonSchema = {
    type: "object" as const,
    additionalProperties: false,
    properties: {
      userPartyName: {
        type: "string" as const,
        description: "Clean legal entity name of the uploading org's party. Strip parenthetical defined terms and trailing punctuation. Empty string if unknown.",
      },
      counterpartyName: {
        type: "string" as const,
        description: "Clean legal entity name of the OTHER party (must differ from userPartyName). Strip parenthetical defined terms and trailing punctuation. Empty string if unknown.",
      },
      userDefinedTerm: {
        type: "string" as const,
        description: "Short defined term or abbreviation for the user's party (e.g. 'Client', 'Service Organization', 'BAL'). Not the entity name. Empty string if unknown.",
      },
      counterpartyDefinedTerm: {
        type: "string" as const,
        description: "Short defined term or abbreviation for the counterparty (e.g. 'Provider', 'BRIL', 'BAL'). Not the entity name. Empty string if unknown.",
      },
      contractType: { type: "string" as const },
      overallRisk: { type: "string" as const, enum: ["high", "medium", "low"] },
      executiveSummary: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "3-5 bullet executive summary",
      },
      topRedFlags: {
        type: "array" as const,
        items: { type: "string" as const },
        description: "Up to 3 critical red flag headlines",
      },
    },
    required: [
      "userPartyName",
      "counterpartyName",
      "userDefinedTerm",
      "counterpartyDefinedTerm",
      "contractType",
      "overallRisk",
      "executiveSummary",
      "topRedFlags",
    ],
  };

  // Use streaming to avoid SDK timeout on slow responses
  const stream = client.beta.messages.stream({
    model: QUICK_SCAN_MODEL,
    max_tokens: QUICK_SCAN_MAX_TOKENS,
    system: prompt.system,
    messages: [{ role: "user", content: prompt.user }],
    output_config: {
      format: {
        type: "json_schema" as const,
        schema: jsonSchema,
      },
    },
  } as any); // eslint-disable-line -- output_config is beta API

  const finalMessage = await stream.finalMessage();

  const textBlocks = finalMessage.content.filter((b) => b.type === "text");
  const responseText = textBlocks
    .map((b) => (b as { type: "text"; text: string }).text)
    .join("");

  if (!responseText) {
    throw new Error("Quick scan returned no text content");
  }

  const raw = JSON.parse(responseText);
  const parsed = quickScanResultSchema.parse(raw);
  return parsed;
}
