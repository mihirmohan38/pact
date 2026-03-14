// apps/web/lib/ai/prompts/clause-chat.ts
//
// System prompt and message builder for the Ask AI (Clause-Level Chat) feature.
//
// Design:
//   - Short system prompt (~100 tokens) — Haiku is fast when the prompt is lean.
//   - Selected text is placed in the FIRST user message (not system prompt)
//     so multi-turn conversation flows naturally.
//   - Contract metadata (type, party names) is included in the system prompt
//     for context without consuming user message space.

// ─── Types ──────────────────────────────────────────────────────────────────

export interface ClauseChatPromptInput {
  selectedText: string;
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

/**
 * Build the system prompt for clause chat. Includes contract context
 * (type + party names) when available.
 */
export function buildClauseChatSystemPrompt(input: ClauseChatPromptInput): string {
  const parts: string[] = [
    "You are a contract analyst assisting an in-house legal professional. Answer questions about the contract clause below. Be concise, specific, and practical. This is not legal advice.",
  ];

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
 * Build the full messages array for the Claude API call.
 *
 * First user message always wraps the selected clause text with the user's
 * question. Subsequent messages pass through as-is from conversation history.
 */
export function buildClauseChatMessages(
  input: ClauseChatPromptInput,
  conversationHistory: Array<{ role: "user" | "assistant"; content: string }>,
  newUserMessage: string,
): Array<{ role: "user" | "assistant"; content: string }> {
  // If this is the first message, wrap the clause with the question.
  if (conversationHistory.length === 0) {
    return [
      {
        role: "user" as const,
        content: `Here is the contract clause:\n\n"""\n${input.selectedText}\n"""\n\n${newUserMessage}`,
      },
    ];
  }

  // Multi-turn: return full history + new question.
  return [
    ...conversationHistory,
    { role: "user" as const, content: newUserMessage },
  ];
}
