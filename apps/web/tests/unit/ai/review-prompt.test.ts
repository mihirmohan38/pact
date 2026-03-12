// apps/web/tests/unit/ai/review-prompt.test.ts
//
// Unit tests for the contract review prompt builder.
//
// These tests verify prompt CONSTRUCTION, not AI output quality. They ensure:
//   - The prompt has the expected structural sections
//   - Party context is injected correctly
//   - The document-at-top / instructions-at-bottom layout follows
//     Anthropic's long-context best practices
//
// Why test prompt construction?
//   Prompts are the most fragile part of the AI pipeline. A stray edit to the
//   system prompt can silently degrade output quality. These tests act as
//   guardrails — any structural change to the prompt must be intentional.

import { describe, it, expect } from "vitest";
import { buildReviewPrompt } from "../../../lib/ai/prompts/review";

// ─── Fixtures ────────────────────────────────────────────────────────────────

interface ReviewPromptInput {
  markdown: string;
  metadata: {
    contractType: string | null;
    wordCount: number;
    clauseCount: number;
    redlineCount: number;
    commentCount: number;
  };
  callerParty: "internal" | "counterparty";
  partyNames?: {
    internal: string;
    counterparty: string;
  };
}

function makeInput(overrides: Partial<ReviewPromptInput> = {}): ReviewPromptInput {
  return {
    markdown: `---
Contract Type: MSA
Total Redlines: 0 (0 pending, 0 accepted, 0 rejected)
---

[¶1] ## 1 Definitions

[¶2] "Service" means the professional consulting services provided by Vendor.

[¶3] ## 2 Indemnification

[¶4] Vendor shall indemnify Client for all losses arising from breach of this Agreement.

[¶5] ## 3 Limitation of Liability

[¶6] In no event shall either party's aggregate liability exceed the fees paid in the prior 12 months.`,
    metadata: {
      contractType: "MSA",
      wordCount: 85,
      clauseCount: 3,
      redlineCount: 0,
      commentCount: 0,
    },
    callerParty: "internal",
    partyNames: {
      internal: "Acme Corp",
      counterparty: "Vendor Inc",
    },
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("buildReviewPrompt", () => {
  describe("return structure", () => {
    it("returns an object with system and user properties", () => {
      const prompt = buildReviewPrompt(makeInput());

      expect(prompt).toHaveProperty("system");
      expect(prompt).toHaveProperty("user");
      expect(typeof prompt.system).toBe("string");
      expect(typeof prompt.user).toBe("string");
    });

    it("returns non-empty system and user strings", () => {
      const prompt = buildReviewPrompt(makeInput());

      expect(prompt.system.length).toBeGreaterThan(0);
      expect(prompt.user.length).toBeGreaterThan(0);
    });
  });

  describe("system prompt content", () => {
    it("contains a role definition", () => {
      const prompt = buildReviewPrompt(makeInput());

      expect(prompt.system.toLowerCase()).toMatch(
        /contract\s+review|contract\s+analysis|contract\s+analyst/i
      );
    });

    it("contains MSA risk areas", () => {
      const prompt = buildReviewPrompt(makeInput());

      // Key MSA risk areas should be present
      expect(prompt.system).toMatch(/indemnif/i);
      expect(prompt.system).toMatch(/liabilit/i);
      expect(prompt.system).toMatch(/terminat/i);
      expect(prompt.system).toMatch(/IP|intellectual property|work product/i);
    });

    it("contains market benchmarks inline", () => {
      const prompt = buildReviewPrompt(makeInput());

      // Market standards should be embedded in the risk areas
      expect(prompt.system).toMatch(/12-24 months/);
      expect(prompt.system).toMatch(/Net 30/i);
      expect(prompt.system).toMatch(/30 days/);
    });

    it("contains output schema specification", () => {
      const prompt = buildReviewPrompt(makeInput());

      expect(prompt.system).toMatch(/anchorId|anchor_id/i);
      expect(prompt.system).toMatch(/severity/i);
      expect(prompt.system).toMatch(/finding/i);
      expect(prompt.system).toMatch(/suggestedLanguage|suggested_language/i);
    });

    it("contains pre-output checks", () => {
      const prompt = buildReviewPrompt(makeInput());

      // Should mention verifying anchorIds reference real markers
      expect(prompt.system).toMatch(/anchor|¶/);
      expect(prompt.system).toMatch(/verify|check/i);
    });

    it("contains the empty-string convention for structured output", () => {
      const prompt = buildReviewPrompt(makeInput());

      expect(prompt.system).toContain('""');
      expect(prompt.system).toMatch(/empty string/i);
    });

    it("contains negotiability guidance", () => {
      const prompt = buildReviewPrompt(makeInput());

      expect(prompt.system).toMatch(/negotiability/i);
      expect(prompt.system).toContain("high");
      expect(prompt.system).toContain("medium");
      expect(prompt.system).toContain("low");
      expect(prompt.system).toContain("none");
    });
  });

  describe("user message content", () => {
    it("contains the contract markdown", () => {
      const input = makeInput();
      const prompt = buildReviewPrompt(input);

      expect(prompt.user).toContain("Vendor shall indemnify Client");
      expect(prompt.user).toContain("Limitation of Liability");
    });

    it("contains party context", () => {
      const prompt = buildReviewPrompt(
        makeInput({
          callerParty: "internal",
          partyNames: {
            internal: "Acme Corp",
            counterparty: "Vendor Inc",
          },
        })
      );

      expect(prompt.user).toContain("Acme Corp");
      expect(prompt.user).toContain("Vendor Inc");
    });

    it("places document at TOP and instructions at BOTTOM", () => {
      const input = makeInput();
      const prompt = buildReviewPrompt(input);

      const contractPos = prompt.user.indexOf("Vendor shall indemnify");
      const instructionPos = prompt.user.search(/analyz|identif|review|respond/i);

      expect(contractPos).toBeLessThan(instructionPos);
      expect(contractPos).toBeGreaterThanOrEqual(0);
      expect(instructionPos).toBeGreaterThanOrEqual(0);
    });
  });

  describe("party name injection", () => {
    it("injects party names when provided", () => {
      const prompt = buildReviewPrompt(
        makeInput({
          partyNames: {
            internal: "Acme Corp",
            counterparty: "BigCo LLC",
          },
        })
      );

      expect(prompt.user).toContain("Acme Corp");
      expect(prompt.user).toContain("BigCo LLC");
      expect(prompt.user).toMatch(/internal|your\s*(position|organization|party)/i);
    });

    it("uses defaults when party names are not provided", () => {
      const input = makeInput();
      delete (input as unknown as Record<string, unknown>).partyNames;
      const prompt = buildReviewPrompt(input);

      expect(prompt.user.length).toBeGreaterThan(0);
      expect(prompt.user).not.toContain("undefined");
      expect(prompt.user).not.toContain("null");
    });
  });

  describe("metadata reflection", () => {
    it("includes contract type in the prompt context when known", () => {
      const prompt = buildReviewPrompt(
        makeInput({ metadata: { ...makeInput().metadata, contractType: "MSA" } })
      );

      expect(prompt.user).toContain("MSA");
    });

    it("handles null contract type gracefully", () => {
      const prompt = buildReviewPrompt(
        makeInput({ metadata: { ...makeInput().metadata, contractType: null } })
      );

      expect(prompt.system).not.toContain(": null");
      expect(prompt.user).not.toContain(": null");
    });
  });

  describe("system prompt is static (does not vary by input)", () => {
    it("produces identical system prompts for different contract types", () => {
      const promptMsa = buildReviewPrompt(
        makeInput({ metadata: { ...makeInput().metadata, contractType: "MSA" } })
      );
      const promptNull = buildReviewPrompt(
        makeInput({ metadata: { ...makeInput().metadata, contractType: null } })
      );

      // System prompt is now static — no conditional checklist injection.
      // This makes it ideal for prompt caching.
      expect(promptMsa.system).toBe(promptNull.system);
    });

    it("produces identical system prompts for different parties", () => {
      const promptInternal = buildReviewPrompt(
        makeInput({ callerParty: "internal" })
      );
      const promptCounterparty = buildReviewPrompt(
        makeInput({ callerParty: "counterparty" })
      );

      expect(promptInternal.system).toBe(promptCounterparty.system);
    });
  });
});
