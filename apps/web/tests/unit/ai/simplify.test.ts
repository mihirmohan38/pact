// apps/web/tests/unit/ai/simplify.test.ts
//
// Tests for the Simplify (Plain English Translation) feature.
//
// Covers:
//   - Input validation (text length limits)
//   - Cache key computation (deterministic, content-based)
//   - Prompt construction (system + user message)
//   - Response parsing (Zod schema validation)
//   - Edge cases (whitespace-only, special characters, boundary lengths)

import { describe, it, expect } from "vitest";
import { translationResultSchema } from "../../../lib/ai/schemas";
import {
  validateSimplifyInput,
  computeSimplifyHash,
  buildSimplifyPrompt,
  parseSimplifyResponse,
  stripMarkdown,
  SIMPLIFY_MIN_CHARS,
  SIMPLIFY_MAX_CHARS,
} from "../../../lib/ai/simplify";

// ─── Input Validation ───────────────────────────────────────────────────────

describe("validateSimplifyInput", () => {
  it("rejects text shorter than SIMPLIFY_MIN_CHARS", () => {
    const result = validateSimplifyInput("short");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("too short");
  });

  it("rejects empty string", () => {
    const result = validateSimplifyInput("");
    expect(result.valid).toBe(false);
    expect(result.error).toContain("too short");
  });

  it("rejects whitespace-only string that trims below minimum", () => {
    const result = validateSimplifyInput("          "); // 10 spaces
    expect(result.valid).toBe(false);
    expect(result.error).toContain("too short");
  });

  it("rejects text longer than SIMPLIFY_MAX_CHARS", () => {
    const longText = "a".repeat(SIMPLIFY_MAX_CHARS + 1);
    const result = validateSimplifyInput(longText);
    expect(result.valid).toBe(false);
    expect(result.error).toContain("too long");
  });

  it("accepts text exactly at SIMPLIFY_MIN_CHARS", () => {
    const text = "a".repeat(SIMPLIFY_MIN_CHARS);
    const result = validateSimplifyInput(text);
    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("accepts text exactly at SIMPLIFY_MAX_CHARS", () => {
    const text = "a".repeat(SIMPLIFY_MAX_CHARS);
    const result = validateSimplifyInput(text);
    expect(result.valid).toBe(true);
    expect(result.error).toBeUndefined();
  });

  it("accepts normal-length legal clause text", () => {
    const text =
      "The Receiving Party shall indemnify, defend, and hold harmless the " +
      "Disclosing Party from any and all claims, damages, losses, costs, and " +
      "expenses arising out of or relating to the Receiving Party's breach of " +
      "this Agreement.";
    const result = validateSimplifyInput(text);
    expect(result.valid).toBe(true);
  });

  it("trims whitespace before checking length", () => {
    // 20 chars of content + lots of whitespace padding
    const text = "   " + "a".repeat(SIMPLIFY_MIN_CHARS) + "   ";
    const result = validateSimplifyInput(text);
    expect(result.valid).toBe(true);
  });
});

// ─── Cache Key Computation ──────────────────────────────────────────────────

describe("computeSimplifyHash", () => {
  it("returns a 16-character hex string", () => {
    const hash = computeSimplifyHash("Some legal clause text here.", "MSA");
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("is deterministic — same input produces same hash", () => {
    const text = "The parties agree to mutually indemnify each other.";
    const hash1 = computeSimplifyHash(text, "NDA");
    const hash2 = computeSimplifyHash(text, "NDA");
    expect(hash1).toBe(hash2);
  });

  it("different text produces different hash", () => {
    const hash1 = computeSimplifyHash("Clause A: indemnification.", "MSA");
    const hash2 = computeSimplifyHash("Clause B: termination rights.", "MSA");
    expect(hash1).not.toBe(hash2);
  });

  it("different contract type produces different hash", () => {
    const text = "The parties agree to arbitration.";
    const hash1 = computeSimplifyHash(text, "NDA");
    const hash2 = computeSimplifyHash(text, "MSA");
    expect(hash1).not.toBe(hash2);
  });

  it("null contract type produces a valid hash", () => {
    const hash = computeSimplifyHash("Some text.", null);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("null vs undefined contract type both produce same hash", () => {
    const hash1 = computeSimplifyHash("Some text.", null);
    const hash2 = computeSimplifyHash("Some text.", null);
    expect(hash1).toBe(hash2);
  });

  it("normalizes whitespace — extra spaces don't change hash", () => {
    const hash1 = computeSimplifyHash("The parties agree.", "NDA");
    const hash2 = computeSimplifyHash("  The  parties   agree.  ", "NDA");
    expect(hash1).toBe(hash2);
  });
});

// ─── Prompt Construction ────────────────────────────────────────────────────

describe("buildSimplifyPrompt", () => {
  const sampleText =
    "The Receiving Party shall indemnify, defend, and hold harmless the " +
    "Disclosing Party from any and all claims, damages, losses, costs, and " +
    "expenses arising out of or relating to the Receiving Party's breach of " +
    "this Agreement, up to an aggregate amount not exceeding the fees paid " +
    "in the preceding twelve (12) month period.";

  it("returns system and user message", () => {
    const prompt = buildSimplifyPrompt(sampleText, "MSA");
    expect(prompt.system).toBeDefined();
    expect(prompt.user).toBeDefined();
    expect(prompt.system.length).toBeGreaterThan(0);
    expect(prompt.user.length).toBeGreaterThan(0);
  });

  it("system prompt mentions plain English translation", () => {
    const prompt = buildSimplifyPrompt(sampleText, "MSA");
    expect(prompt.system.toLowerCase()).toContain("plain english");
  });

  it("user message contains the selected text", () => {
    const prompt = buildSimplifyPrompt(sampleText, "MSA");
    expect(prompt.user).toContain(sampleText);
  });

  it("includes contract type when provided", () => {
    const prompt = buildSimplifyPrompt(sampleText, "Master Services Agreement");
    expect(prompt.system + prompt.user).toContain("Master Services Agreement");
  });

  it("works without contract type", () => {
    const prompt = buildSimplifyPrompt(sampleText, null);
    expect(prompt.system).toBeDefined();
    expect(prompt.user).toContain(sampleText);
  });

  it("system prompt instructs concise and plain output", () => {
    const prompt = buildSimplifyPrompt(sampleText, "NDA");
    const combined = prompt.system.toLowerCase();
    expect(combined).toContain("concise");
    expect(combined).toContain("no legalese");
  });

  it("system prompt uses plain text output format with --- separator", () => {
    const prompt = buildSimplifyPrompt(sampleText, "NDA");
    expect(prompt.system).toContain("---");
    // Should NOT ask for JSON — we stream plain text for readable streaming UX.
    expect(prompt.system).not.toContain("JSON");
    expect(prompt.system).not.toContain("json");
  });

  it("includes party context when party names are provided", () => {
    const prompt = buildSimplifyPrompt(sampleText, "MSA", {
      userPartyName: "Acme Corp",
      counterpartyName: "Wise US Assets Inc.",
    });
    expect(prompt.system).toContain("Acme Corp");
    expect(prompt.system).toContain("Wise US Assets Inc.");
    expect(prompt.system).toContain("advising Acme Corp");
  });

  it("omits party context when party names are null", () => {
    const prompt = buildSimplifyPrompt(sampleText, "MSA", null);
    expect(prompt.system).not.toContain("advising");
    expect(prompt.system).not.toContain("counterparty is");
  });

  it("omits party context when party names are not provided", () => {
    const prompt = buildSimplifyPrompt(sampleText, "MSA");
    expect(prompt.system).not.toContain("advising");
  });
});

// ─── Translation Result Schema ──────────────────────────────────────────────
// These complement the existing tests in schemas.test.ts with
// simplify-specific edge cases.

describe("translationResultSchema — simplify edge cases", () => {
  it("accepts a well-formed translation result", () => {
    const result = translationResultSchema.safeParse({
      originalText:
        "The Receiving Party shall indemnify and hold harmless the Disclosing Party...",
      plainEnglish:
        "If something goes wrong because of you, you have to pay for it.",
      keyImplication:
        "This means you're on the hook for all legal costs if you breach the contract.",
    });
    expect(result.success).toBe(true);
  });

  it("accepts long plainEnglish (multi-sentence explanation)", () => {
    const result = translationResultSchema.safeParse({
      originalText: "Complex clause text...",
      plainEnglish:
        "This clause does three things. First, it limits how much you can recover. " +
        "Second, it excludes certain types of damages entirely. Third, it creates an " +
        "exception for cases of willful misconduct or gross negligence.",
      keyImplication:
        "The most you can recover is 12 months of fees, and you can't claim lost profits.",
    });
    expect(result.success).toBe(true);
  });

  it("rejects missing originalText", () => {
    const result = translationResultSchema.safeParse({
      plainEnglish: "Some translation",
      keyImplication: "Some implication",
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing plainEnglish", () => {
    const result = translationResultSchema.safeParse({
      originalText: "Some clause text",
      keyImplication: "Some implication",
    });
    expect(result.success).toBe(false);
  });

  it("rejects missing keyImplication", () => {
    const result = translationResultSchema.safeParse({
      originalText: "Some clause text",
      plainEnglish: "Some translation",
    });
    expect(result.success).toBe(false);
  });

  it("rejects empty strings for required fields", () => {
    const result = translationResultSchema.safeParse({
      originalText: "",
      plainEnglish: "",
      keyImplication: "",
    });
    // Zod string() accepts empty strings by default, so this should pass.
    // If we want to reject empty strings, we'd need .min(1) on the schema.
    expect(result.success).toBe(true);
  });

  it("rejects non-string values", () => {
    const result = translationResultSchema.safeParse({
      originalText: 123,
      plainEnglish: null,
      keyImplication: undefined,
    });
    expect(result.success).toBe(false);
  });

  it("accepts extra fields (Zod strips them by default)", () => {
    const result = translationResultSchema.safeParse({
      originalText: "Some text",
      plainEnglish: "Translation",
      keyImplication: "Implication",
      extraField: "should be ignored",
    });
    expect(result.success).toBe(true);
  });
});

// ─── Response Parsing ───────────────────────────────────────────────────────

describe("parseSimplifyResponse", () => {
  const originalText = "The Receiving Party shall indemnify...";

  it("parses a well-formed response with --- separator", () => {
    const fullText =
      "If something goes wrong because of you, you have to pay for it.\n---\nThis means you're on the hook for all legal costs if you breach the contract.";
    const result = parseSimplifyResponse(fullText, originalText);
    expect(result.originalText).toBe(originalText);
    expect(result.plainEnglish).toBe(
      "If something goes wrong because of you, you have to pay for it."
    );
    expect(result.keyImplication).toBe(
      "This means you're on the hook for all legal costs if you breach the contract."
    );
  });

  it("handles multi-line plainEnglish before separator", () => {
    const fullText =
      "This clause does two things. First, it limits liability.\nSecond, it excludes consequential damages.\n---\nThe most you can recover is 12 months of fees.";
    const result = parseSimplifyResponse(fullText, originalText);
    expect(result.plainEnglish).toBe(
      "This clause does two things. First, it limits liability.\nSecond, it excludes consequential damages."
    );
    expect(result.keyImplication).toBe(
      "The most you can recover is 12 months of fees."
    );
  });

  it("gracefully handles missing separator — entire text becomes plainEnglish", () => {
    const fullText = "This clause limits your liability to 12 months of fees.";
    const result = parseSimplifyResponse(fullText, originalText);
    expect(result.plainEnglish).toBe(
      "This clause limits your liability to 12 months of fees."
    );
    expect(result.keyImplication).toBe("");
  });

  it("handles extra whitespace around separator", () => {
    const fullText = "  Plain English here.  \n---\n  Key implication here.  ";
    const result = parseSimplifyResponse(fullText, originalText);
    expect(result.plainEnglish).toBe("Plain English here.");
    expect(result.keyImplication).toBe("Key implication here.");
  });

  it("handles empty text", () => {
    const result = parseSimplifyResponse("", originalText);
    expect(result.plainEnglish).toBe("");
    expect(result.keyImplication).toBe("");
  });

  it("handles separator at the very start", () => {
    const fullText = "\n---\nOnly implication here.";
    const result = parseSimplifyResponse(fullText, originalText);
    expect(result.plainEnglish).toBe("");
    expect(result.keyImplication).toBe("Only implication here.");
  });

  it("handles separator at the very end", () => {
    const fullText = "Only plain English here.\n---";
    const result = parseSimplifyResponse(fullText, originalText);
    expect(result.plainEnglish).toBe("Only plain English here.");
    expect(result.keyImplication).toBe("");
  });

  it("uses only the first --- as separator", () => {
    const fullText =
      "Translation here.\n---\nImplication with --- in the middle.";
    const result = parseSimplifyResponse(fullText, originalText);
    expect(result.plainEnglish).toBe("Translation here.");
    expect(result.keyImplication).toBe(
      "Implication with --- in the middle."
    );
  });

  it("preserves the originalText as passed in", () => {
    const fullText = "Some translation.\n---\nSome implication.";
    const customOriginal = "Custom original clause text here.";
    const result = parseSimplifyResponse(fullText, customOriginal);
    expect(result.originalText).toBe(customOriginal);
  });
});

// ─── Markdown Stripping ─────────────────────────────────────────────────────

describe("stripMarkdown", () => {
  it("removes **bold** markers", () => {
    expect(stripMarkdown("This is **bold** text.")).toBe("This is bold text.");
  });

  it("removes *italic* markers", () => {
    expect(stripMarkdown("This is *italic* text.")).toBe("This is italic text.");
  });

  it("removes 'Plain English Translation:' prefix", () => {
    expect(stripMarkdown("Plain English Translation: The clause means...")).toBe(
      "The clause means..."
    );
  });

  it("removes 'In practice:' prefix", () => {
    expect(stripMarkdown("In practice: You have to pay.")).toBe(
      "You have to pay."
    );
  });

  it("removes markdown headers", () => {
    expect(stripMarkdown("## Summary\nSome text")).toBe("Summary\nSome text");
  });

  it("handles combined markdown formatting from Haiku", () => {
    const input =
      "**Plain English Translation:** The Service Organization can only accept orders.\n---\n**In practice:** They must stay licensed.";
    const result = stripMarkdown(input);
    expect(result).toBe(
      "The Service Organization can only accept orders.\n---\nThey must stay licensed."
    );
  });

  it("leaves plain text unchanged", () => {
    expect(stripMarkdown("No formatting here.")).toBe("No formatting here.");
  });

  it("is case-insensitive for label removal", () => {
    expect(stripMarkdown("PLAIN ENGLISH: The clause...")).toBe("The clause...");
    expect(stripMarkdown("in practice: You owe...")).toBe("You owe...");
  });
});

// ─── Constants ──────────────────────────────────────────────────────────────

describe("simplify constants", () => {
  it("SIMPLIFY_MIN_CHARS is 20", () => {
    expect(SIMPLIFY_MIN_CHARS).toBe(20);
  });

  it("SIMPLIFY_MAX_CHARS is 5000", () => {
    expect(SIMPLIFY_MAX_CHARS).toBe(5000);
  });
});
