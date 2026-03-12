// apps/web/tests/unit/ai/extract.test.ts
//
// Unit tests for the Tiptap JSON → structured Markdown extractor.
//
// These are the most important tests in the AI pipeline. The extractor
// is the bridge between the editor's data model and what Claude sees.
// If IDs are lost, comments are misplaced, or section numbers are wrong,
// every downstream AI feature breaks.
//
// Test strategy:
//   - Build Tiptap JSON fixtures inline (not from .docx files) so we control
//     the exact structure and can test edge cases precisely.
//   - Verify: redline IDs preserved, comment placement, section numbering,
//     party visibility filtering, table extraction, nested structures.

import { describe, it, expect } from "vitest";
import {
  extractForAi,
  type RedlineRow,
  type CommentRow,
  type ExtractionContext,
} from "../../../lib/ai/extract";
import type { JSONContent } from "@tiptap/core";

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Build a minimal Tiptap doc with the given content blocks. */
function makeDoc(...blocks: JSONContent[]): JSONContent {
  return { type: "doc", content: blocks };
}

/** Build a paragraph with text content. */
function makeParagraph(text: string, marks?: JSONContent["marks"]): JSONContent {
  return {
    type: "paragraph",
    content: [{ type: "text", text, ...(marks ? { marks } : {}) }],
  };
}

/** Build a heading with text content. */
function makeHeading(text: string, level: number): JSONContent {
  return {
    type: "heading",
    attrs: { level },
    content: [{ type: "text", text }],
  };
}

/** Build a paragraph with mixed text + marked text nodes. */
function makeMixedParagraph(
  ...parts: Array<{ text: string; marks?: JSONContent["marks"] }>
): JSONContent {
  return {
    type: "paragraph",
    content: parts.map((p) => ({
      type: "text" as const,
      text: p.text,
      ...(p.marks ? { marks: p.marks } : {}),
    })),
  };
}

function makeRedline(overrides: Partial<RedlineRow> = {}): RedlineRow {
  return {
    id: "r-1",
    markId: "mark-1",
    changeType: "insert",
    authorDisplayName: "Jane Smith",
    party: "counterparty",
    status: "pending",
    originalText: null,
    proposedText: "inserted text",
    ...overrides,
  };
}

function makeComment(overrides: Partial<CommentRow> = {}): CommentRow {
  return {
    id: "c-1",
    anchorMarkId: "comment-mark-1",
    authorDisplayName: "John Doe",
    party: "internal",
    visibility: "internal",
    body: "This needs review",
    resolvedAt: null,
    ...overrides,
  };
}

function makeContext(
  overrides: Partial<ExtractionContext> = {}
): ExtractionContext {
  return {
    redlines: [],
    comments: [],
    callerParty: "internal",
    contractType: null,
    ...overrides,
  };
}

// ─── Basic Extraction ─────────────────────────────────────────────────────────

describe("extractForAi", () => {
  describe("basic text extraction", () => {
    it("extracts plain text from a simple document", () => {
      const doc = makeDoc(
        makeParagraph("Hello world"),
        makeParagraph("Second paragraph")
      );
      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("Hello world");
      expect(result.markdown).toContain("Second paragraph");
    });

    it("extracts headings with section numbers", () => {
      const doc = makeDoc(
        makeHeading("Definitions", 2),
        makeParagraph("Some definitions here."),
        makeHeading("Indemnification", 2),
        makeParagraph("Each party shall indemnify...")
      );
      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("## 1 Definitions");
      expect(result.markdown).toContain("## 2 Indemnification");
    });

    it("preserves existing section numbers in headings", () => {
      const doc = makeDoc(
        makeHeading("8. Indemnification", 2),
        makeParagraph("Each party shall indemnify...")
      );
      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("8. Indemnification");
      // Should NOT add an additional auto-generated number
      expect(result.markdown).not.toContain("## 1 8.");
    });

    it("handles nested headings (h2 → h3)", () => {
      const doc = makeDoc(
        makeHeading("General Terms", 2),
        makeHeading("Definitions", 3),
        makeParagraph("A defined term."),
        makeHeading("Scope", 3),
        makeParagraph("The scope of this agreement.")
      );
      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("## 1 General Terms");
      expect(result.markdown).toContain("### 1.1 Definitions");
      expect(result.markdown).toContain("### 1.2 Scope");
    });

    it("returns correct metadata", () => {
      const doc = makeDoc(
        makeHeading("Section One", 2),
        makeParagraph("Some text here"),
        makeHeading("Section Two", 2),
        makeParagraph("More text here")
      );
      const result = extractForAi(doc, makeContext({ contractType: "NDA" }));

      expect(result.metadata.contractType).toBe("NDA");
      expect(result.metadata.clauseCount).toBe(2);
      expect(result.metadata.wordCount).toBeGreaterThan(0);
      expect(result.metadata.redlineCount).toBe(0);
      expect(result.metadata.commentCount).toBe(0);
    });
  });

  // ─── Redline Annotations ──────────────────────────────────────────────────

  describe("redline annotations", () => {
    it("annotates inserted text with redline metadata", () => {
      const redline = makeRedline({
        markId: "abc-123",
        changeType: "insert",
        authorDisplayName: "Acme Corp",
        party: "counterparty",
        status: "pending",
      });

      const doc = makeDoc(
        makeMixedParagraph(
          { text: "Each party shall " },
          {
            text: "arising directly from",
            marks: [
              {
                type: "insertionMark",
                attrs: { redlineId: "abc-123", authorName: "Acme Corp" },
              },
            ],
          },
          { text: " negligent acts." }
        )
      );

      const result = extractForAi(doc, makeContext({ redlines: [redline] }));

      expect(result.markdown).toContain(
        '[INSERTED id="abc-123" by Acme Corp (counterparty) | pending]"arising directly from"[/INSERTED]'
      );
      expect(result.metadata.redlineCount).toBe(1);
    });

    it("annotates deleted text with redline metadata", () => {
      const redline = makeRedline({
        markId: "def-456",
        changeType: "delete",
        authorDisplayName: "Acme Corp",
        party: "counterparty",
        status: "pending",
      });

      const doc = makeDoc(
        makeMixedParagraph(
          { text: "shall indemnify " },
          {
            text: "and hold harmless",
            marks: [
              {
                type: "deletionMark",
                attrs: { redlineId: "def-456", authorName: "Acme Corp" },
              },
            ],
          },
          { text: " the other party" }
        )
      );

      const result = extractForAi(doc, makeContext({ redlines: [redline] }));

      expect(result.markdown).toContain(
        '[DELETED id="def-456" by Acme Corp (counterparty) | pending]"and hold harmless"[/DELETED]'
      );
    });

    it("preserves redline IDs exactly — critical for triage mapping", () => {
      const markId = "550e8400-e29b-41d4-a716-446655440000";
      const redline = makeRedline({ markId });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "some inserted text",
          marks: [
            {
              type: "insertionMark",
              attrs: { redlineId: markId, authorName: "Test" },
            },
          ],
        })
      );

      const result = extractForAi(doc, makeContext({ redlines: [redline] }));

      expect(result.markdown).toContain(`id="${markId}"`);
    });

    it("handles multiple redlines in the same paragraph", () => {
      const redline1 = makeRedline({
        markId: "r1",
        authorDisplayName: "Jane",
      });
      const redline2 = makeRedline({
        markId: "r2",
        changeType: "delete",
        authorDisplayName: "Jane",
      });

      const doc = makeDoc(
        makeMixedParagraph(
          {
            text: "new text",
            marks: [
              {
                type: "insertionMark",
                attrs: { redlineId: "r1", authorName: "Jane" },
              },
            ],
          },
          { text: " normal text " },
          {
            text: "old text",
            marks: [
              {
                type: "deletionMark",
                attrs: { redlineId: "r2", authorName: "Jane" },
              },
            ],
          }
        )
      );

      const result = extractForAi(
        doc,
        makeContext({ redlines: [redline1, redline2] })
      );

      expect(result.markdown).toContain('[INSERTED id="r1"');
      expect(result.markdown).toContain('[DELETED id="r2"');
    });

    it("shows accepted/rejected status on resolved redlines", () => {
      const redline = makeRedline({
        markId: "resolved-1",
        status: "accepted",
      });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "accepted text",
          marks: [
            {
              type: "insertionMark",
              attrs: { redlineId: "resolved-1", authorName: "Test" },
            },
          ],
        })
      );

      const result = extractForAi(doc, makeContext({ redlines: [redline] }));

      expect(result.markdown).toContain("| accepted]");
    });

    it("labels internal party redlines as 'your team'", () => {
      const redline = makeRedline({
        markId: "internal-1",
        party: "internal",
        authorDisplayName: "Our Lawyer",
      });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "our change",
          marks: [
            {
              type: "insertionMark",
              attrs: { redlineId: "internal-1", authorName: "Our Lawyer" },
            },
          ],
        })
      );

      const result = extractForAi(doc, makeContext({ redlines: [redline] }));

      expect(result.markdown).toContain("(your team)");
    });

    it("handles redline marks without matching DB row gracefully", () => {
      // Mark exists in doc but no redline in the DB
      const doc = makeDoc(
        makeMixedParagraph({
          text: "orphaned mark",
          marks: [
            {
              type: "insertionMark",
              attrs: { redlineId: "orphan-id", authorName: "Ghost" },
            },
          ],
        })
      );

      const result = extractForAi(doc, makeContext({ redlines: [] }));

      // Should still include the mark with limited info, not crash
      expect(result.markdown).toContain("INSERTED");
      expect(result.markdown).toContain("Ghost");
    });
  });

  // ─── Comment Placement ────────────────────────────────────────────────────

  describe("comment placement", () => {
    it("places comments after the paragraph containing their anchor", () => {
      const comment = makeComment({
        anchorMarkId: "cm-1",
        body: "This clause is too broad",
        authorDisplayName: "Alice",
      });

      const doc = makeDoc(
        makeMixedParagraph(
          { text: "The indemnifying party shall " },
          {
            text: "cover all damages",
            marks: [
              {
                type: "commentMark",
                attrs: { commentId: "cm-1" },
              },
            ],
          },
          { text: " without limitation." }
        )
      );

      const result = extractForAi(
        doc,
        makeContext({ comments: [comment] })
      );

      expect(result.markdown).toContain("cover all damages");
      expect(result.markdown).toContain("[COMMENT by Alice (your team)");
      expect(result.markdown).toContain('"This clause is too broad"');
      expect(result.markdown).toContain("unresolved");
    });

    it("shows resolved status on resolved comments", () => {
      const comment = makeComment({
        anchorMarkId: "cm-2",
        resolvedAt: new Date(),
      });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "some text",
          marks: [
            { type: "commentMark", attrs: { commentId: "cm-2" } },
          ],
        })
      );

      const result = extractForAi(
        doc,
        makeContext({ comments: [comment] })
      );

      expect(result.markdown).toContain("resolved");
    });

    it("does not duplicate comments when the same anchor appears multiple times", () => {
      const comment = makeComment({ anchorMarkId: "cm-dup" });

      // Two text nodes with the same comment mark (split by formatting)
      const doc = makeDoc({
        type: "paragraph",
        content: [
          {
            type: "text",
            text: "first part",
            marks: [
              { type: "commentMark", attrs: { commentId: "cm-dup" } },
            ],
          },
          {
            type: "text",
            text: " second part",
            marks: [
              { type: "commentMark", attrs: { commentId: "cm-dup" } },
              { type: "bold" },
            ],
          },
        ],
      });

      const result = extractForAi(
        doc,
        makeContext({ comments: [comment] })
      );

      // Should only appear once
      const matches = result.markdown.match(/\[COMMENT/g) ?? [];
      expect(matches.length).toBe(1);
    });

    it("handles multiple comments on the same anchor", () => {
      const comment1 = makeComment({
        anchorMarkId: "cm-multi",
        body: "First comment",
        authorDisplayName: "Alice",
      });
      const comment2 = makeComment({
        id: "c-2",
        anchorMarkId: "cm-multi",
        body: "Second comment",
        authorDisplayName: "Bob",
      });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "disputed text",
          marks: [
            { type: "commentMark", attrs: { commentId: "cm-multi" } },
          ],
        })
      );

      const result = extractForAi(
        doc,
        makeContext({ comments: [comment1, comment2] })
      );

      expect(result.markdown).toContain("First comment");
      expect(result.markdown).toContain("Second comment");
    });
  });

  // ─── Party Visibility ─────────────────────────────────────────────────────

  describe("party visibility filtering", () => {
    it("includes internal comments for the caller's own party", () => {
      const comment = makeComment({
        party: "internal",
        visibility: "internal",
        body: "Internal note",
      });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "text",
          marks: [
            {
              type: "commentMark",
              attrs: { commentId: comment.anchorMarkId },
            },
          ],
        })
      );

      const result = extractForAi(
        doc,
        makeContext({ comments: [comment], callerParty: "internal" })
      );

      expect(result.markdown).toContain("Internal note");
    });

    it("excludes internal comments from the opposing party", () => {
      const comment = makeComment({
        party: "counterparty",
        visibility: "internal",
        body: "Their secret note",
      });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "text",
          marks: [
            {
              type: "commentMark",
              attrs: { commentId: comment.anchorMarkId },
            },
          ],
        })
      );

      const result = extractForAi(
        doc,
        makeContext({ comments: [comment], callerParty: "internal" })
      );

      expect(result.markdown).not.toContain("Their secret note");
    });

    it("includes external comments regardless of party", () => {
      const comment = makeComment({
        party: "counterparty",
        visibility: "external",
        body: "Shared discussion",
      });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "text",
          marks: [
            {
              type: "commentMark",
              attrs: { commentId: comment.anchorMarkId },
            },
          ],
        })
      );

      const result = extractForAi(
        doc,
        makeContext({ comments: [comment], callerParty: "internal" })
      );

      expect(result.markdown).toContain("Shared discussion");
    });

    it("comment count reflects only visible comments", () => {
      const visible = makeComment({
        anchorMarkId: "v1",
        party: "internal",
        visibility: "internal",
      });
      const hidden = makeComment({
        id: "c-2",
        anchorMarkId: "h1",
        party: "counterparty",
        visibility: "internal",
        body: "Hidden",
      });
      const external = makeComment({
        id: "c-3",
        anchorMarkId: "e1",
        party: "counterparty",
        visibility: "external",
      });

      const doc = makeDoc(makeParagraph("text"));
      const result = extractForAi(
        doc,
        makeContext({
          comments: [visible, hidden, external],
          callerParty: "internal",
        })
      );

      // visible (internal, same party) + external = 2
      // hidden (internal, different party) excluded
      expect(result.metadata.commentCount).toBe(2);
    });
  });

  // ─── Metadata Header ─────────────────────────────────────────────────────

  describe("metadata header", () => {
    it("includes contract type when provided", () => {
      const doc = makeDoc(makeParagraph("text"));
      const result = extractForAi(
        doc,
        makeContext({ contractType: "MSA" })
      );

      expect(result.markdown).toContain("Contract Type: MSA");
    });

    it("includes redline status counts", () => {
      const redlines = [
        makeRedline({ markId: "r1", status: "pending" }),
        makeRedline({ markId: "r2", status: "pending" }),
        makeRedline({ markId: "r3", status: "accepted" }),
      ];

      const doc = makeDoc(makeParagraph("text"));
      const result = extractForAi(doc, makeContext({ redlines }));

      expect(result.markdown).toContain("Total Redlines: 3");
      expect(result.markdown).toContain("2 pending");
      expect(result.markdown).toContain("1 accepted");
    });

    it("includes party names when provided", () => {
      const doc = makeDoc(makeParagraph("text"));
      const result = extractForAi(
        doc,
        makeContext({
          partyNames: {
            internal: "Pact Inc",
            counterparty: "Acme Corp",
          },
        })
      );

      expect(result.markdown).toContain("Pact Inc (you)");
      expect(result.markdown).toContain("Acme Corp (counterparty)");
    });
  });

  // ─── Table Extraction ─────────────────────────────────────────────────────

  describe("table extraction", () => {
    it("extracts simple tables as Markdown", () => {
      const doc = makeDoc({
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableHeader",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "Name" }] },
                ],
              },
              {
                type: "tableHeader",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "Value" }] },
                ],
              },
            ],
          },
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "Fee" }] },
                ],
              },
              {
                type: "tableCell",
                content: [
                  { type: "paragraph", content: [{ type: "text", text: "$100" }] },
                ],
              },
            ],
          },
        ],
      });

      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("| [¶1] Name | [¶2] Value |");
      expect(result.markdown).toContain("| --- | --- |");
      expect(result.markdown).toContain("| [¶3] Fee | [¶4] $100 |");
    });

    it("preserves redlines inside table cells", () => {
      const redline = makeRedline({ markId: "table-r1" });

      const doc = makeDoc({
        type: "table",
        content: [
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                content: [
                  {
                    type: "paragraph",
                    content: [
                      {
                        type: "text",
                        text: "changed",
                        marks: [
                          {
                            type: "insertionMark",
                            attrs: {
                              redlineId: "table-r1",
                              authorName: "Test",
                            },
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      });

      const result = extractForAi(
        doc,
        makeContext({ redlines: [redline] })
      );

      expect(result.markdown).toContain('[INSERTED id="table-r1"');
    });
  });

  // ─── Lists ────────────────────────────────────────────────────────────────

  describe("list extraction", () => {
    it("extracts bullet lists", () => {
      const doc = makeDoc({
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [makeParagraph("First item")],
          },
          {
            type: "listItem",
            content: [makeParagraph("Second item")],
          },
        ],
      });

      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("- First item");
      expect(result.markdown).toContain("- Second item");
    });

    it("extracts ordered lists", () => {
      const doc = makeDoc({
        type: "orderedList",
        content: [
          {
            type: "listItem",
            content: [makeParagraph("Step one")],
          },
          {
            type: "listItem",
            content: [makeParagraph("Step two")],
          },
        ],
      });

      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("1. Step one");
      expect(result.markdown).toContain("2. Step two");
    });
  });

  // ─── Page Wrappers ────────────────────────────────────────────────────────

  describe("page wrappers", () => {
    it("traverses through page wrapper nodes", () => {
      const doc = {
        type: "doc",
        content: [
          {
            type: "page",
            content: [
              makeParagraph("Page 1 content"),
            ],
          },
          {
            type: "page",
            content: [
              makeParagraph("Page 2 content"),
            ],
          },
        ],
      };

      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("Page 1 content");
      expect(result.markdown).toContain("Page 2 content");
    });
  });

  // ─── Edge Cases ───────────────────────────────────────────────────────────

  describe("edge cases", () => {
    it("handles empty document", () => {
      const doc = makeDoc();
      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("---");
      expect(result.metadata.wordCount).toBeGreaterThanOrEqual(0);
      expect(result.metadata.clauseCount).toBe(0);
    });

    it("handles document with only headings, no content", () => {
      const doc = makeDoc(
        makeHeading("Empty Section", 2)
      );
      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("Empty Section");
      expect(result.metadata.clauseCount).toBe(1);
    });

    it("handles text node with both insertion mark and comment mark", () => {
      const redline = makeRedline({ markId: "dual-1" });
      const comment = makeComment({ anchorMarkId: "dual-cm" });

      const doc = makeDoc(
        makeMixedParagraph({
          text: "doubly marked",
          marks: [
            {
              type: "insertionMark",
              attrs: { redlineId: "dual-1", authorName: "Test" },
            },
            {
              type: "commentMark",
              attrs: { commentId: "dual-cm" },
            },
          ],
        })
      );

      const result = extractForAi(
        doc,
        makeContext({ redlines: [redline], comments: [comment] })
      );

      // Both annotations should be present
      expect(result.markdown).toContain('[INSERTED id="dual-1"');
      expect(result.markdown).toContain("[COMMENT");
    });

    it("handles paragraph with no text content", () => {
      const doc = makeDoc({ type: "paragraph", content: [] });
      const result = extractForAi(doc, makeContext());

      // Should not crash
      expect(result.markdown).toBeDefined();
    });

    it("handles deeply nested structure without stack overflow", () => {
      // blockquote → paragraph (a simple nesting test, not infinitely deep)
      const doc = makeDoc({
        type: "blockquote",
        content: [makeParagraph("Quoted text")],
      });
      const result = extractForAi(doc, makeContext());

      expect(result.markdown).toContain("> [¶1] Quoted text");
    });
  });
});
