// apps/web/lib/ai/clause-chat.ts
//
// Core logic for the Ask AI (Clause-Level Chat) feature.
//
// Provides:
//   - Input validation (text length, message count, message length)
//   - Constants for limits
//
// All constants are plain values safe for client import.

// ─── Constants ──────────────────────────────────────────────────────────────

/** Minimum characters in the selected clause. Below this, Ask AI is hidden. */
export const CLAUSE_CHAT_MIN_CHARS = 20;

/** Maximum characters in the selected clause sent to Haiku. */
export const CLAUSE_CHAT_MAX_CHARS = 5000;

/** Maximum number of messages in a single conversation (user + assistant). */
export const CLAUSE_CHAT_MAX_MESSAGES = 20;

/** Maximum length of a single user message. */
export const CLAUSE_CHAT_MAX_MESSAGE_LENGTH = 10000;

// ─── Input Validation ───────────────────────────────────────────────────────

export interface ClauseChatValidation {
  valid: boolean;
  error?: string;
}

/**
 * Validate clause chat input before sending to the API.
 * Checks selected text length, message history count, and new message length.
 */
export function validateClauseChatInput(
  selectedText: string,
  messages: Array<{ role: string; content: string }>,
  newMessage: string,
): ClauseChatValidation {
  const trimmedText = selectedText.trim();
  const trimmedMessage = newMessage.trim();

  if (trimmedText.length < CLAUSE_CHAT_MIN_CHARS) {
    return {
      valid: false,
      error: `Selection too short — select at least a full clause or sentence.`,
    };
  }

  if (trimmedText.length > CLAUSE_CHAT_MAX_CHARS) {
    return {
      valid: false,
      error: `Selection too long (${trimmedText.length.toLocaleString()} characters). Try selecting a single clause or paragraph.`,
    };
  }

  if (trimmedMessage.length === 0) {
    return {
      valid: false,
      error: "Message cannot be empty.",
    };
  }

  if (trimmedMessage.length > CLAUSE_CHAT_MAX_MESSAGE_LENGTH) {
    return {
      valid: false,
      error: `Message too long (${trimmedMessage.length.toLocaleString()} characters). Keep it under ${CLAUSE_CHAT_MAX_MESSAGE_LENGTH.toLocaleString()}.`,
    };
  }

  if (messages.length >= CLAUSE_CHAT_MAX_MESSAGES) {
    return {
      valid: false,
      error: `Conversation limit reached (${CLAUSE_CHAT_MAX_MESSAGES} messages). Close and start a new chat.`,
    };
  }

  return { valid: true };
}
