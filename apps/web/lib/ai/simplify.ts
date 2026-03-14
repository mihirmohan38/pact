// apps/web/lib/ai/simplify.ts
//
// Core logic for the Simplify (Plain English Translation) feature.
//
// Provides:
//   - Input validation (text length limits)
//   - Cache key computation (deterministic hash of selected text + contract type)
//   - Prompt construction (system + user message for Haiku)
//
// NOTE: computeSimplifyHash uses Node's `crypto` module and is server-only.
// SIMPLIFY_MIN_CHARS and SIMPLIFY_MAX_CHARS are plain constants safe for
// client import. validateSimplifyInput is also client-safe.

// ─── Constants ──────────────────────────────────────────────────────────────

/** Minimum characters for a meaningful simplification. Below this, the
 *  Simplify button is hidden in the FloatingContextBar. */
export const SIMPLIFY_MIN_CHARS = 20;

/** Maximum characters to send to Haiku. Above this, the popover shows
 *  an error asking the user to select a shorter range. */
export const SIMPLIFY_MAX_CHARS = 5000;

// ─── Input Validation ───────────────────────────────────────────────────────

export interface SimplifyValidation {
  valid: boolean;
  error?: string;
  trimmedText?: string;
}

/**
 * Validate that the selected text is within acceptable bounds.
 * Trims whitespace before checking length.
 */
export function validateSimplifyInput(text: string): SimplifyValidation {
  const trimmed = text.trim();

  if (trimmed.length < SIMPLIFY_MIN_CHARS) {
    return {
      valid: false,
      error: `Selection too short — select at least a full clause or sentence.`,
    };
  }

  if (trimmed.length > SIMPLIFY_MAX_CHARS) {
    return {
      valid: false,
      error: `Selection too long (${trimmed.length.toLocaleString()} characters). Try selecting a single clause or paragraph.`,
    };
  }

  return { valid: true, trimmedText: trimmed };
}

// ─── Cache Key (server-only) ────────────────────────────────────────────────

/**
 * Compute a deterministic hash for caching simplify results.
 *
 * Same selected text + same contract type = same hash = cache hit.
 * Different contract types produce different hashes because the
 * translation may differ by context (e.g., "IP assignment" means
 * different things in an employment vs. vendor agreement).
 *
 * Whitespace is normalized before hashing so that minor selection
 * differences (trailing space, extra newlines) don't bust the cache.
 */
export function computeSimplifyHash(
  text: string,
  contractType: string | null,
): string {
  // eslint-disable-next-line
  const { createHash } = require("crypto") as typeof import("crypto");
  const normalized = text.trim().replace(/\s+/g, " ");
  const payload = JSON.stringify({ text: normalized, contractType });
  return createHash("sha256").update(payload).digest("hex").slice(0, 16);
}

// ─── Prompt Construction (server-only) ──────────────────────────────────────

/**
 * Build the system and user messages for the Haiku simplify call.
 *
 * Design constraints:
 *   - Minimal tokens (~150-200 input) for fast response.
 *   - Contract type gives domain context without sending the full doc.
 *   - Explicit "not legal advice" framing.
 *   - Plain text output (not JSON) so streaming shows readable text.
 *
 * Output format:
 *   Line 1+: Plain English translation (1-3 sentences)
 *   "---" separator
 *   Line after separator: Key implication (1 sentence)
 *
 * The API route parses this with `parseSimplifyResponse()`.
 */
export function buildSimplifyPrompt(
  selectedText: string,
  contractType: string | null,
  partyNames?: { userPartyName: string; counterpartyName: string } | null,
  definedTerms?: { user: string; counterparty: string } | null,
): { system: string; user: string } {
  const contractContext = contractType
    ? `Contract type: ${contractType}.`
    : "Contract type: unknown.";

  const partyContext = partyNames
    ? `You are advising ${partyNames.userPartyName}. The counterparty is ${partyNames.counterpartyName}. Frame translations from ${partyNames.userPartyName}'s perspective — use "you" for their obligations and rights, and refer to the counterparty by name.`
    : "";

  const termContext = definedTerms?.user && definedTerms?.counterparty
    ? `In this contract, "${definedTerms.user}" refers to ${partyNames?.userPartyName ?? "the user's party"} and "${definedTerms.counterparty}" refers to ${partyNames?.counterpartyName ?? "the counterparty"}.`
    : "";

  const extraContext = [partyContext, termContext].filter(Boolean).join("\n");
  const system = `You translate contract clauses into plain English. ${contractContext}
${extraContext ? `\n${extraContext}\n` : ""}
Rules:
- Plain, jargon-free English. No legalese.
- Accurate to the legal meaning.
- No headers, labels, bold, or markdown formatting. Just plain sentences.
- Be concise: 2-3 sentences max for the translation.

Output format (no labels, no prefixes, just the sentences):
2-3 sentence plain English translation.
---
1 sentence: what this means in practice.`;

  const user = selectedText;

  return { system, user };
}

// ─── Response Parsing ───────────────────────────────────────────────────────

/**
 * Parse the plain-text response from Haiku into structured fields.
 *
 * Expected format:
 *   "Plain English translation here.\n---\nKey implication here."
 *
 * If the separator is missing, the entire text is used as plainEnglish
 * and keyImplication is left empty. This graceful fallback ensures we
 * never fail to display a result.
 */
export function parseSimplifyResponse(
  fullText: string,
  originalText: string,
): { originalText: string; plainEnglish: string; keyImplication: string } {
  // Strip markdown formatting that Haiku sometimes adds despite instructions.
  const cleaned = stripMarkdown(fullText);
  const separatorIndex = cleaned.indexOf("\n---");

  if (separatorIndex === -1) {
    // No separator — treat entire text as the plain English translation.
    return {
      originalText,
      plainEnglish: cleaned.trim(),
      keyImplication: "",
    };
  }

  const plainEnglish = cleaned.slice(0, separatorIndex).trim();
  const keyImplication = cleaned.slice(separatorIndex + 4).trim(); // +4 for "\n---"

  return {
    originalText,
    plainEnglish,
    keyImplication,
  };
}

/**
 * Strip markdown formatting from Haiku's output.
 * Removes: **bold**, *italic*, headers (##), and common label prefixes
 * that Haiku adds despite being told not to.
 */
export function stripMarkdown(text: string): string {
  return text
    // Remove **bold** markers
    .replace(/\*\*/g, "")
    // Remove *italic* markers (but not the content)
    .replace(/(?<!\*)\*(?!\*)/g, "")
    // Remove common label prefixes Haiku likes to add
    .replace(/^(?:Plain English(?:\s+Translation)?|In practice|Summary|Translation):\s*/gim, "")
    // Remove markdown headers
    .replace(/^#{1,3}\s+/gm, "");
}
