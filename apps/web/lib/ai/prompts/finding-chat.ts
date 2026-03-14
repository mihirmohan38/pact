// apps/web/lib/ai/prompts/finding-chat.ts
//
// System prompt and message builder for the Finding Chat feature
// (chat input inside AI analysis bubbles).
//
// Design:
//   - Intent detection baked into the system prompt — Claude infers whether
//     the user wants a clarification (conversational) or a refinement
//     (updated suggested language). No mode toggle.
//   - JSON response format: { message, suggestion }. When the user is
//     asking a question, suggestion is null. When the user wants a change,
//     suggestion contains the revised clause text.
//   - Finding context (severity, category, rationale, current/suggested
//     language) goes in the FIRST user message — same pattern as ad-hoc
//     clause chat. Subsequent turns append questions only.
//   - Contract metadata (type, party names) in system prompt for framing.
//   - Model: Haiku 4.5 — fast enough for conversational iteration.

import type { ReviewFinding } from "@/components/editor/hooks/useAiAnalysis";

// ─── Types ──────────────────────────────────────────────────────────────────

export interface FindingChatPromptInput {
  finding: ReviewFinding;
  /** The current suggested language — may differ from finding.suggestedLanguage if the user has refined it via chat. */
  currentSuggestion: string | null;
  contractType: string | null;
  userPartyName: string | null;
  counterpartyName: string | null;
  /** Defined terms used in the contract (e.g. "Client" / "Provider") */
  definedTerms?: {
    user: string;
    counterparty: string;
  } | null;
}

// ─── System Prompt ──────────────────────────────────────────────────────────

const FINDING_CHAT_SYSTEM_PROMPT = `You are a contract analyst helping an in-house legal professional refine an AI review finding. This is not legal advice.

You have two modes — infer which one to use from the user's message:

CLARIFY: The user is asking about the finding — why it matters, what market standard looks like, what the risk is, etc. Respond conversationally. Set "suggestion" to null.

REFINE: The user wants to change the suggested language — add a cure period, cap liability, make it mutual, soften wording, etc. Provide the full revised clause text in "suggestion" and explain what you changed in "message".

Always respond as JSON with exactly this shape:
{ "message": "your explanation", "suggestion": "revised clause text" | null }

Rules:
- "message" is always present and non-empty.
- "suggestion" is null for clarifications, a string for refinements.
- When refining, "suggestion" must contain the COMPLETE revised clause text, not just the changed portion.
- When refining, "message" should briefly explain what changed and why.
- Be concise and practical. Avoid repeating the full clause text in "message" — the user can see it in the suggestion block.
- Do not output anything outside the JSON object.`;

/**
 * Build the system prompt for finding chat. Includes contract context
 * (type + party names) when available.
 */
export function buildFindingChatSystemPrompt(input: FindingChatPromptInput): string {
  const parts: string[] = [FINDING_CHAT_SYSTEM_PROMPT];

  if (input.contractType) {
    parts.push(`Contract type: ${input.contractType}.`);
  }

  if (input.userPartyName && input.counterpartyName) {
    parts.push(
      `You are advising ${input.userPartyName}. The counterparty is ${input.counterpartyName}. Frame answers from ${input.userPartyName}'s perspective.`,
    );
  } else if (input.userPartyName) {
    parts.push(`You are advising ${input.userPartyName}.`);
  }

  if (input.definedTerms?.user && input.definedTerms?.counterparty) {
    parts.push(
      `In this contract, "${input.definedTerms.user}" refers to ${input.userPartyName ?? "the user's party"} and "${input.definedTerms.counterparty}" refers to ${input.counterpartyName ?? "the counterparty"}.`,
    );
  }

  return parts.join("\n\n");
}

// ─── Message Builder ────────────────────────────────────────────────────────

/**
 * Build the finding context block for the first user message.
 * Includes all finding metadata so Claude can reference severity,
 * rationale, and current/suggested language in its responses.
 */
function buildFindingContextBlock(input: FindingChatPromptInput): string {
  const { finding, currentSuggestion } = input;
  const lines: string[] = [
    "Here is an AI review finding for this contract:",
    "",
    `Clause: ${finding.clause}`,
    `Severity: ${finding.severity}`,
    `Category: ${finding.category}`,
    `Finding: ${finding.finding}`,
    `Rationale: ${finding.rationale}`,
  ];

  if (finding.currentLanguage) {
    lines.push("", 'Current language:', '"""', finding.currentLanguage, '"""');
  }

  // Use the latest suggestion (which may have been refined in earlier chat turns)
  const suggestion = currentSuggestion ?? finding.suggestedLanguage;
  if (suggestion) {
    lines.push("", 'Suggested language:', '"""', suggestion, '"""');
  }

  return lines.join("\n");
}

/**
 * JSON prefill — appended as the last assistant message to force the model
 * to continue from `{` and always produce valid JSON. The opening brace is
 * prepended to the accumulated response in the hook's parser.
 */
export const FINDING_CHAT_JSON_PREFILL = "{";

/**
 * Build the full messages array for the Claude API call.
 *
 * First user message wraps the finding context with the user's question.
 * Subsequent messages pass through as-is from conversation history.
 *
 * The last message is always an assistant prefill `{` to force JSON output.
 * The hook prepends `{` to the streamed response before parsing.
 */
export function buildFindingChatMessages(
  input: FindingChatPromptInput,
  conversationHistory: Array<{ role: "user" | "assistant"; content: string }>,
  newUserMessage: string,
): Array<{ role: "user" | "assistant"; content: string }> {
  const messages: Array<{ role: "user" | "assistant"; content: string }> = [];

  // First message: full finding context + user's question.
  if (conversationHistory.length === 0) {
    const context = buildFindingContextBlock(input);
    messages.push({
      role: "user" as const,
      content: `${context}\n\n${newUserMessage}`,
    });
  } else {
    // Multi-turn: return full history + new question.
    messages.push(...conversationHistory);
    messages.push({ role: "user" as const, content: newUserMessage });
  }

  // Prefill: force the model to start its response with `{`.
  messages.push({ role: "assistant" as const, content: FINDING_CHAT_JSON_PREFILL });

  return messages;
}
