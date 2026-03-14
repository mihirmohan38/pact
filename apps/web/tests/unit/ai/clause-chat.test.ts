// apps/web/tests/unit/ai/clause-chat.test.ts
//
// Tests for the Ask AI (Clause-Level Chat) feature.
//
// Covers:
//   - Input validation (text length, message count, message length)
//   - Prompt construction (system prompt + message builder)
//   - Edge cases (whitespace, boundaries, multi-turn)

import { describe, it, expect } from "vitest";
import {
  validateClauseChatInput,
  CLAUSE_CHAT_MIN_CHARS,
  CLAUSE_CHAT_MAX_CHARS,
  CLAUSE_CHAT_MAX_MESSAGES,
  CLAUSE_CHAT_MAX_MESSAGE_LENGTH,
} from "../../../lib/ai/clause-chat";
import {
  buildClauseChatSystemPrompt,
  buildClauseChatMessages,
} from "../../../lib/ai/prompts/clause-chat";

// ─── Input Validation ───────────────────────────────────────────────────────

describe("validateClauseChatInput", () => {
  const validText = "a".repeat(CLAUSE_CHAT_MIN_CHARS);
  const validMessage = "What does this mean?";

  it("rejects selected text shorter than CLAUSE_CHAT_MIN_CHARS", () => {
    const result = validateClauseChatInput("short", [], validMessage);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("too short");
  });

  it("rejects selected text longer than CLAUSE_CHAT_MAX_CHARS", () => {
    const longText = "a".repeat(CLAUSE_CHAT_MAX_CHARS + 1);
    const result = validateClauseChatInput(longText, [], validMessage);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("too long");
  });

  it("rejects empty message", () => {
    const result = validateClauseChatInput(validText, [], "");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("empty");
  });

  it("rejects whitespace-only message", () => {
    const result = validateClauseChatInput(validText, [], "   ");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("empty");
  });

  it("rejects message longer than CLAUSE_CHAT_MAX_MESSAGE_LENGTH", () => {
    const longMessage = "a".repeat(CLAUSE_CHAT_MAX_MESSAGE_LENGTH + 1);
    const result = validateClauseChatInput(validText, [], longMessage);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("too long");
  });

  it("rejects when messages array exceeds CLAUSE_CHAT_MAX_MESSAGES", () => {
    const messages = Array.from({ length: CLAUSE_CHAT_MAX_MESSAGES }, (_, i) => ({
      role: i % 2 === 0 ? "user" : "assistant",
      content: "msg",
    }));
    const result = validateClauseChatInput(validText, messages, validMessage);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("limit reached");
  });

  it("accepts valid input at minimum text boundary", () => {
    const result = validateClauseChatInput(validText, [], validMessage);
    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("accepts valid input at maximum text boundary", () => {
    const maxText = "a".repeat(CLAUSE_CHAT_MAX_CHARS);
    const result = validateClauseChatInput(maxText, [], validMessage);
    expect(result.valid).toBe(true);
  });

  it("trims whitespace from selected text before checking length", () => {
    // 10 spaces + 5 chars = trimmed to 5, below minimum
    const result = validateClauseChatInput("          short", [], validMessage);
    expect(result.valid).toBe(false);
  });
});

// ─── System Prompt ──────────────────────────────────────────────────────────

describe("buildClauseChatSystemPrompt", () => {
  it("includes contract type when provided", () => {
    const prompt = buildClauseChatSystemPrompt({
      selectedText: "some clause",
      contractType: "Master Service Agreement",
      userPartyName: null,
      counterpartyName: null,
    });
    expect(prompt).toContain("Master Service Agreement");
  });

  it("omits contract type when null", () => {
    const prompt = buildClauseChatSystemPrompt({
      selectedText: "some clause",
      contractType: null,
      userPartyName: null,
      counterpartyName: null,
    });
    expect(prompt).not.toContain("Contract type");
  });

  it("includes both party names when provided", () => {
    const prompt = buildClauseChatSystemPrompt({
      selectedText: "some clause",
      contractType: null,
      userPartyName: "Acme Corp",
      counterpartyName: "Beta Inc",
    });
    expect(prompt).toContain("Acme Corp");
    expect(prompt).toContain("Beta Inc");
  });

  it("includes only user party name when counterparty is null", () => {
    const prompt = buildClauseChatSystemPrompt({
      selectedText: "some clause",
      contractType: null,
      userPartyName: "Acme Corp",
      counterpartyName: null,
    });
    expect(prompt).toContain("Acme Corp");
    expect(prompt).not.toContain("counterparty");
  });

  it("always includes the base instruction and disclaimer", () => {
    const prompt = buildClauseChatSystemPrompt({
      selectedText: "some clause",
      contractType: null,
      userPartyName: null,
      counterpartyName: null,
    });
    expect(prompt).toContain("contract analyst");
    expect(prompt).toContain("not legal advice");
  });
});

// ─── Message Builder ────────────────────────────────────────────────────────

describe("buildClauseChatMessages", () => {
  const input = {
    selectedText: "The Licensee shall pay royalties quarterly.",
    contractType: null,
    userPartyName: null,
    counterpartyName: null,
  };

  it("wraps selected text in first user message", () => {
    const messages = buildClauseChatMessages(input, [], "What does this mean?");
    expect(messages).toHaveLength(1);
    expect(messages[0]!.role).toBe("user");
    expect(messages[0]!.content).toContain('"""');
    expect(messages[0]!.content).toContain("The Licensee shall pay royalties quarterly.");
    expect(messages[0]!.content).toContain("What does this mean?");
  });

  it("preserves conversation history in multi-turn", () => {
    const history = [
      { role: "user" as const, content: "First question" },
      { role: "assistant" as const, content: "First answer" },
    ];
    const messages = buildClauseChatMessages(input, history, "Follow-up");
    expect(messages).toHaveLength(3);
    expect(messages[0]!.content).toBe("First question");
    expect(messages[1]!.content).toBe("First answer");
    expect(messages[2]!.content).toBe("Follow-up");
  });

  it("does not wrap clause text in follow-up messages", () => {
    const history = [
      { role: "user" as const, content: "Original question with clause" },
      { role: "assistant" as const, content: "Answer" },
    ];
    const messages = buildClauseChatMessages(input, history, "Follow-up");
    // The follow-up should NOT contain the clause wrapper
    expect(messages[2]!.content).toBe("Follow-up");
    expect(messages[2]!.content).not.toContain('"""');
  });

  it("returns correct roles for all messages", () => {
    const history = [
      { role: "user" as const, content: "Q1" },
      { role: "assistant" as const, content: "A1" },
      { role: "user" as const, content: "Q2" },
      { role: "assistant" as const, content: "A2" },
    ];
    const messages = buildClauseChatMessages(input, history, "Q3");
    expect(messages.map((m) => m.role)).toEqual([
      "user", "assistant", "user", "assistant", "user",
    ]);
  });
});
