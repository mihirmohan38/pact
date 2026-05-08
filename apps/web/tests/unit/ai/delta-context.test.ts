// apps/web/tests/unit/ai/delta-context.test.ts
//
// Unit tests for the delta context annotation function (annotateDeltaContext).
//
// Test strategy:
//   - Build markdown strings that mimic the output of extractForAi() with
//     [INSERTED id="..."] and [DELETED id="..."] tags.
//   - Verify that [DELTA] wrappers are added only to matching changes.
//   - Verify the [DELTA CONTEXT] summary block is prepended correctly.
//   - Test all filter combinations: partyFilter only, baselineDate only, both.
//   - Test edge cases: null createdAt, unknown authors, no matches.

import { describe, it, expect } from "vitest";
import {
  annotateDeltaContext,
  type DeltaRedlineInput,
  type DeltaCommentInput,
  type DeltaFilter,
} from "../../../lib/ai/extract";

// ─── Helpers ────────────────────────────────────────────────────────────────

function makeRedlineInput(overrides: Partial<DeltaRedlineInput> = {}): DeltaRedlineInput {
  return {
    id: "r-1",
    authorDisplayName: "Jane Smith",
    createdAt: new Date("2026-01-10"),
    markId: "mark-1",
    ...overrides,
  };
}

function makeCommentInput(overrides: Partial<DeltaCommentInput> = {}): DeltaCommentInput {
  return {
    id: "c-1",
    authorDisplayName: "Jane Smith",
    createdAt: new Date("2026-01-10"),
    ...overrides,
  };
}

// Sample markdown with INSERTED and DELETED tags (simulating extractForAi output)
const SAMPLE_MARKDOWN = `---
Contract Type: MSA
---

[¶1] ## 1 Definitions

[¶2] The following terms have the meanings set forth below.

[¶3] [INSERTED id="mark-1" by Jane Smith (counterparty) | pending]"reasonable efforts"[/INSERTED] shall mean commercially reasonable efforts.

[¶4] [DELETED id="mark-2" by John Doe (your team) | pending]"best efforts"[/DELETED] has been removed.

[¶5] ## 2 Liability

[¶6] Liability is [INSERTED id="mark-3" by Jane Smith (counterparty) | pending]"limited to fees paid"[/INSERTED] in the prior 12 months.

[¶7] Standard boilerplate clause here.

[COMMENT by Jane Smith (counterparty) | external | unresolved]
"This needs to be mutual"
[/COMMENT]

[COMMENT by John Doe (your team) | internal | unresolved]
"I agree with the above"
[/COMMENT]`;

// ─── Tests ──────────────────────────────────────────────────────────────────

describe("annotateDeltaContext", () => {
  // ── Party Filter Tests ──────────────────────────────────────────────────

  describe("party filter", () => {
    it("wraps only counterparty redlines when partyFilter is counterparty", () => {
      const redlines: DeltaRedlineInput[] = [
        makeRedlineInput({ markId: "mark-1", authorDisplayName: "Jane Smith" }),
        makeRedlineInput({ id: "r-2", markId: "mark-2", authorDisplayName: "John Doe" }),
        makeRedlineInput({ id: "r-3", markId: "mark-3", authorDisplayName: "Jane Smith" }),
      ];
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        partyMap: {
          "Jane Smith": "counterparty",
          "John Doe": "internal",
        },
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      // mark-1 and mark-3 (Jane Smith = counterparty) should be wrapped
      expect(result).toContain('[DELTA][INSERTED id="mark-1"');
      expect(result).toContain('[DELTA][INSERTED id="mark-3"');

      // mark-2 (John Doe = internal) should NOT be wrapped
      expect(result).not.toContain('[DELTA][DELETED id="mark-2"');
      // But the original tag should still be there
      expect(result).toContain('[DELETED id="mark-2"');
    });

    it("wraps only internal redlines when partyFilter is internal", () => {
      const redlines: DeltaRedlineInput[] = [
        makeRedlineInput({ markId: "mark-1", authorDisplayName: "Jane Smith" }),
        makeRedlineInput({ id: "r-2", markId: "mark-2", authorDisplayName: "John Doe" }),
      ];
      const filter: DeltaFilter = {
        partyFilter: "internal",
        partyMap: {
          "Jane Smith": "counterparty",
          "John Doe": "internal",
        },
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      // mark-2 (John Doe = internal) should be wrapped
      expect(result).toContain('[DELTA][DELETED id="mark-2"');

      // mark-1 (Jane Smith = counterparty) should NOT be wrapped
      expect(result).not.toContain('[DELTA][INSERTED id="mark-1"');
    });
  });

  // ── Baseline Date Filter Tests ──────────────────────────────────────────

  describe("baseline date filter", () => {
    it("wraps only redlines created after baseline date", () => {
      const redlines: DeltaRedlineInput[] = [
        makeRedlineInput({ markId: "mark-1", createdAt: new Date("2026-01-05") }),
        makeRedlineInput({ id: "r-2", markId: "mark-2", createdAt: new Date("2026-01-15") }),
        makeRedlineInput({ id: "r-3", markId: "mark-3", createdAt: new Date("2026-01-20") }),
      ];
      const filter: DeltaFilter = {
        baselineDate: new Date("2026-01-10"),
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      // mark-2 and mark-3 (after baseline) should be wrapped
      expect(result).toContain('[DELTA][DELETED id="mark-2"');
      expect(result).toContain('[DELTA][INSERTED id="mark-3"');

      // mark-1 (before baseline) should NOT be wrapped
      expect(result).not.toContain('[DELTA][INSERTED id="mark-1"');
    });

    it("includes redlines with null createdAt when baseline date is set", () => {
      const redlines: DeltaRedlineInput[] = [
        makeRedlineInput({ markId: "mark-1", createdAt: null }),
      ];
      const filter: DeltaFilter = {
        baselineDate: new Date("2026-01-10"),
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      // null createdAt → include (defensive: better to over-include than miss)
      expect(result).toContain('[DELTA][INSERTED id="mark-1"');
    });
  });

  // ── Combined Filter Tests ──────────────────────────────────────────────

  describe("combined filters (party + baseline date)", () => {
    it("requires both conditions to match", () => {
      const redlines: DeltaRedlineInput[] = [
        // Counterparty, before baseline → no match
        makeRedlineInput({ markId: "mark-1", authorDisplayName: "Jane Smith", createdAt: new Date("2026-01-05") }),
        // Internal, after baseline → no match (wrong party)
        makeRedlineInput({ id: "r-2", markId: "mark-2", authorDisplayName: "John Doe", createdAt: new Date("2026-01-15") }),
        // Counterparty, after baseline → match
        makeRedlineInput({ id: "r-3", markId: "mark-3", authorDisplayName: "Jane Smith", createdAt: new Date("2026-01-15") }),
      ];
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        baselineDate: new Date("2026-01-10"),
        partyMap: {
          "Jane Smith": "counterparty",
          "John Doe": "internal",
        },
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      // Only mark-3 matches both conditions
      expect(result).toContain('[DELTA][INSERTED id="mark-3"');

      // mark-1 (before baseline) and mark-2 (wrong party) should NOT be wrapped
      expect(result).not.toContain('[DELTA][INSERTED id="mark-1"');
      expect(result).not.toContain('[DELTA][DELETED id="mark-2"');
    });
  });

  // ── Comment Wrapping Tests ──────────────────────────────────────────────

  describe("comment wrapping", () => {
    it("wraps comments by matching authors", () => {
      const comments: DeltaCommentInput[] = [
        makeCommentInput({ id: "c-1", authorDisplayName: "Jane Smith" }),
      ];
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        partyMap: {
          "Jane Smith": "counterparty",
          "John Doe": "internal",
        },
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, [], comments, filter);

      // Jane Smith's comment should be wrapped
      expect(result).toContain("[DELTA][COMMENT by Jane Smith");

      // John Doe's comment should NOT be wrapped (not in matching comments)
      expect(result).not.toContain("[DELTA][COMMENT by John Doe");
      // But should still be present
      expect(result).toContain("[COMMENT by John Doe");
    });

    it("does not wrap comments when no comments match", () => {
      const comments: DeltaCommentInput[] = [
        makeCommentInput({ id: "c-1", authorDisplayName: "John Doe" }),
      ];
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        partyMap: {
          "Jane Smith": "counterparty",
          "John Doe": "internal",
        },
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, [], comments, filter);

      // No comments should be wrapped (John Doe is internal, filter is counterparty)
      expect(result).not.toContain("[DELTA][COMMENT");
    });
  });

  // ── Context Block Tests ─────────────────────────────────────────────────

  describe("context block", () => {
    it("prepends context block with party filter description", () => {
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        partyMap: { "Jane Smith": "counterparty" },
      };
      const redlines = [makeRedlineInput({ markId: "mark-1" })];

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      expect(result).toContain("[DELTA CONTEXT]");
      expect(result).toContain("Filter: counterparty changes");
      expect(result).toContain("Matching changes: 1 redline, 0 comments");
      expect(result).toContain("Counterparty authors: Jane Smith");
      expect(result).toContain("[/DELTA CONTEXT]");
    });

    it("prepends context block with baseline date description", () => {
      const filter: DeltaFilter = {
        baselineDate: new Date("2026-01-04"),
      };
      const redlines = [
        makeRedlineInput({ markId: "mark-1" }),
        makeRedlineInput({ id: "r-2", markId: "mark-2", authorDisplayName: "John Doe" }),
      ];

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      expect(result).toContain("Filter: since 2026-01-04");
      expect(result).toContain("Matching changes: 2 redlines, 0 comments");
    });

    it("prepends context block with combined filter description", () => {
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        baselineDate: new Date("2026-01-04"),
        partyMap: { "Jane Smith": "counterparty" },
      };
      const redlines = [makeRedlineInput({ markId: "mark-1" })];
      const comments = [makeCommentInput({ authorDisplayName: "Jane Smith" })];

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, comments, filter);

      expect(result).toContain("Filter: counterparty changes since 2026-01-04");
      expect(result).toContain("Matching changes: 1 redline, 1 comment");
    });

    it("includes Internal label when partyFilter is internal", () => {
      const filter: DeltaFilter = {
        partyFilter: "internal",
        partyMap: { "John Doe": "internal" },
      };
      const redlines = [makeRedlineInput({ markId: "mark-1", authorDisplayName: "John Doe" })];

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      expect(result).toContain("Internal authors: John Doe");
    });
  });

  // ── Edge Cases ──────────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("returns unmodified markdown (with context block) when no changes match", () => {
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        partyMap: { "Nobody": "counterparty" },
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, [], [], filter);

      // Context block present but with zero matches
      expect(result).toContain("Matching changes: 0 redlines, 0 comments");

      // No [DELTA] wrappers anywhere in the document body
      expect(result).not.toContain("[DELTA][INSERTED");
      expect(result).not.toContain("[DELTA][DELETED");
      expect(result).not.toContain("[DELTA][COMMENT");
    });

    it("handles redlines with null authorDisplayName", () => {
      const redlines = [
        makeRedlineInput({ markId: "mark-1", authorDisplayName: null }),
      ];
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        partyMap: {},
      };

      // Should not crash, and null author should not match
      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);
      expect(result).not.toContain("[DELTA][INSERTED");
    });

    it("handles redlines without markId (falls back to id)", () => {
      const markdown = `[¶1] [INSERTED id="r-fallback" by Jane (counterparty) | pending]"text"[/INSERTED]`;
      const redlines: DeltaRedlineInput[] = [
        { id: "r-fallback", authorDisplayName: "Jane", createdAt: new Date("2026-01-10") },
        // no markId field
      ];
      const filter: DeltaFilter = {
        baselineDate: new Date("2026-01-01"),
      };

      const result = annotateDeltaContext(markdown, redlines, [], filter);

      expect(result).toContain('[DELTA][INSERTED id="r-fallback"');
    });

    it("preserves multiline INSERTED/DELETED content", () => {
      const markdown = `[INSERTED id="mark-ml" by Jane (counterparty) | pending]"line one
line two"[/INSERTED]`;
      const redlines = [makeRedlineInput({ markId: "mark-ml" })];
      const filter: DeltaFilter = { baselineDate: new Date("2026-01-01") };

      const result = annotateDeltaContext(markdown, redlines, [], filter);

      expect(result).toContain('[DELTA][INSERTED id="mark-ml"');
      expect(result).toContain("line one\nline two");
      expect(result).toContain("[/INSERTED][/DELTA]");
    });

    it("handles multiple matching redlines with the same author", () => {
      const redlines = [
        makeRedlineInput({ markId: "mark-1", authorDisplayName: "Jane Smith" }),
        makeRedlineInput({ id: "r-3", markId: "mark-3", authorDisplayName: "Jane Smith" }),
      ];
      const filter: DeltaFilter = {
        partyFilter: "counterparty",
        partyMap: { "Jane Smith": "counterparty" },
      };

      const result = annotateDeltaContext(SAMPLE_MARKDOWN, redlines, [], filter);

      // Both should be wrapped
      expect(result).toContain('[DELTA][INSERTED id="mark-1"');
      expect(result).toContain('[DELTA][INSERTED id="mark-3"');

      // Author should only appear once in context block
      const authorLine = result.split("\n").find((l) => l.includes("Counterparty authors:"));
      expect(authorLine).toBeDefined();
      // Count occurrences of "Jane Smith" in that line
      const matches = authorLine!.match(/Jane Smith/g);
      expect(matches).toHaveLength(1);
    });
  });
});
