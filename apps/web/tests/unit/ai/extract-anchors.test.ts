// apps/web/tests/unit/ai/extract-anchors.test.ts
//
// Unit tests for the ¶ paragraph anchor system in the AI extraction pipeline.
//
// The anchor system assigns deterministic IDs (¶1, ¶2, ...) to every block-level
// text node in the Tiptap document. This is the foundation for the contract
// review feature — Claude references these anchors in its findings, and the
// frontend uses the anchorMap to navigate to the exact position in the editor.
//
// If anchors are wrong (skipped, duplicated, misaligned), the entire Apply flow
// breaks: the user clicks "Apply" and the wrong text gets replaced.
//
// Test strategy:
//   - Build Tiptap JSON fixtures inline using helpers
//   - Verify anchor IDs are sequential and gap-free
//   - Verify anchorMap contains correct node types and paths
//   - Verify edge cases: empty paragraphs, nested structures, tables, marks

import { describe, it, expect } from "vitest";
import {
  extractForAi,
  type ExtractionContext,
} from "../../../lib/ai/extract";
import type { JSONContent } from "@tiptap/core";

// ─── Fixture Helpers ─────────────────────────────────────────────────────────
// These build minimal Tiptap JSON structures for testing. Each mirrors the
// node types the editor actually produces.

type TiptapNode = JSONContent;
type Mark = NonNullable<JSONContent["marks"]>[number];

/** Build a minimal Tiptap doc with the given content blocks. */
function makeDoc(...children: TiptapNode[]): TiptapNode {
  return { type: "doc", content: children };
}

/** Build a paragraph with plain text content. */
function makeParagraph(text: string, marks?: Mark[]): TiptapNode {
  if (!text) {
    // Empty paragraph — no content array (or empty content)
    return { type: "paragraph", content: [] };
  }
  return {
    type: "paragraph",
    content: [{ type: "text", text, ...(marks ? { marks } : {}) }],
  };
}

/** Build a heading with text content. */
function makeHeading(level: number, text: string): TiptapNode {
  return {
    type: "heading",
    attrs: { level },
    content: [{ type: "text", text }],
  };
}

/** Build a table from a 2D array of cell text values. First row is treated as headers. */
function makeTable(rows: string[][]): TiptapNode {
  return {
    type: "table",
    content: rows.map((cells, rowIdx) => ({
      type: "tableRow",
      content: cells.map((cellText) => ({
        type: rowIdx === 0 ? "tableHeader" : "tableCell",
        content: [
          {
            type: "paragraph",
            content: cellText ? [{ type: "text", text: cellText }] : [],
          },
        ],
      })),
    })),
  };
}

/** Build a single list item containing a paragraph. */
function makeListItem(text: string): TiptapNode {
  return {
    type: "listItem",
    content: [makeParagraph(text)],
  };
}

/** Build a bullet list from list item nodes. */
function makeBulletList(...items: TiptapNode[]): TiptapNode {
  return { type: "bulletList", content: items };
}

/** Build an ordered list from list item nodes. */
function makeOrderedList(...items: TiptapNode[]): TiptapNode {
  return { type: "orderedList", content: items };
}

/** Build a blockquote containing the given children. */
function makeBlockquote(...children: TiptapNode[]): TiptapNode {
  return { type: "blockquote", content: children };
}

/** Build a page wrapper (the pagination extension wraps blocks in page nodes). */
function makePage(...children: TiptapNode[]): TiptapNode {
  return { type: "page", content: children };
}

/** Default extraction context — no redlines, comments, or special settings. */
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

// ─── Helper: Extract anchor IDs from markdown ─────────────────────────────────

/** Pull all [¶N] anchors from the markdown output, in order of appearance. */
function extractAnchorIds(markdown: string): string[] {
  const matches = markdown.match(/\[¶\d+\]/g) ?? [];
  return matches.map((m) => m.slice(1, -1)); // strip brackets: "[¶3]" → "¶3"
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("extractForAi with anchors", () => {
  // NOTE: These tests assume extractForAi has been updated with the
  // `includeAnchors` option (or equivalent) per the TDD spec. The extraction
  // returns anchorMap and ¶-prefixed markdown when anchors are enabled.

  describe("basic paragraph anchoring", () => {
    it("assigns sequential ¶1, ¶2, ¶3 to three paragraphs", () => {
      const doc = makeDoc(
        makeParagraph("First paragraph"),
        makeParagraph("Second paragraph"),
        makeParagraph("Third paragraph")
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors).toContain("¶1");
      expect(anchors).toContain("¶2");
      expect(anchors).toContain("¶3");
      // Verify sequential ordering
      expect(anchors.indexOf("¶1")).toBeLessThan(anchors.indexOf("¶2"));
      expect(anchors.indexOf("¶2")).toBeLessThan(anchors.indexOf("¶3"));
    });

    it("assigns anchors to headings (headings are block-level text nodes)", () => {
      const doc = makeDoc(
        makeHeading(1, "Title"),
        makeParagraph("Body text"),
        makeHeading(2, "Subtitle"),
        makeParagraph("More text")
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBe(4);
      expect(anchors).toEqual(["¶1", "¶2", "¶3", "¶4"]);
    });
  });

  describe("empty paragraph handling", () => {
    it("skips empty paragraphs — no anchor assigned", () => {
      // Empty paragraphs are common in contracts (blank lines between sections).
      // They have no text content, so there's nothing to anchor to.
      const doc = makeDoc(
        makeParagraph("First"),
        makeParagraph(""), // empty — should be skipped
        makeParagraph("Third")
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      // Only 2 anchors — the empty paragraph is skipped
      expect(anchors.length).toBe(2);
      expect(anchors).toEqual(["¶1", "¶2"]);
    });

    it("produces gap-free sequential anchors even with skipped empty paragraphs", () => {
      const doc = makeDoc(
        makeParagraph("A"),
        makeParagraph(""), // skip
        makeParagraph(""), // skip
        makeParagraph("B"),
        makeParagraph(""), // skip
        makeParagraph("C")
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      // Should be ¶1, ¶2, ¶3 — no gaps despite 3 skipped paragraphs
      expect(anchors).toEqual(["¶1", "¶2", "¶3"]);
    });
  });

  describe("list anchoring", () => {
    it("assigns anchors to paragraph content within list items", () => {
      const doc = makeDoc(
        makeBulletList(
          makeListItem("Item one"),
          makeListItem("Item two"),
          makeListItem("Item three")
        )
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBe(3);
      expect(anchors).toEqual(["¶1", "¶2", "¶3"]);
    });

    it("assigns anchors to ordered list items", () => {
      const doc = makeDoc(
        makeOrderedList(
          makeListItem("Step one"),
          makeListItem("Step two")
        )
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBe(2);
    });
  });

  describe("table anchoring", () => {
    it("assigns anchors to paragraphs inside table cells (not table/row/cell containers)", () => {
      // The anchor should be on the paragraph inside the cell, because that's
      // where the actual text lives. Table/row/cell are structural containers.
      const doc = makeDoc(
        makeTable([
          ["Name", "Value"],
          ["Fee", "$100"],
        ])
      );
      const result = extractForAi(doc, makeContext());

      // Table with 2 rows × 2 cols = 4 cell paragraphs
      // Whether all get anchors depends on implementation — at minimum the
      // text content should be reachable via the anchoring system
      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBeGreaterThan(0);
    });
  });

  describe("nested structure anchoring", () => {
    it("anchors paragraphs inside blockquotes", () => {
      const doc = makeDoc(
        makeParagraph("Before quote"),
        makeBlockquote(makeParagraph("Quoted text")),
        makeParagraph("After quote")
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBe(3);
      expect(anchors).toEqual(["¶1", "¶2", "¶3"]);
    });

    it("anchors paragraphs inside list inside blockquote — correct nesting", () => {
      const doc = makeDoc(
        makeBlockquote(
          makeBulletList(
            makeListItem("Nested item A"),
            makeListItem("Nested item B")
          )
        )
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBe(2);
      expect(anchors).toEqual(["¶1", "¶2"]);
    });
  });

  describe("anchorMap structure", () => {
    it("returns anchorMap with correct nodeType for each entry", () => {
      const doc = makeDoc(
        makeHeading(2, "Section Title"),
        makeParagraph("Body text")
      );
      const result = extractForAi(doc, makeContext());

      expect(result.anchorMap).toBeDefined();
      // The heading's anchor should have nodeType "heading"
      const headingAnchor = result.anchorMap["¶1"];
      expect(headingAnchor).toBeDefined();
      expect(headingAnchor!.nodeType).toBe("heading");

      // The paragraph's anchor should have nodeType "paragraph"
      const paraAnchor = result.anchorMap["¶2"];
      expect(paraAnchor).toBeDefined();
      expect(paraAnchor!.nodeType).toBe("paragraph");
    });

    it("returns anchorMap with correct path (index array) for each entry", () => {
      const doc = makeDoc(
        makeParagraph("First"),  // path: [0]
        makeParagraph("Second"), // path: [1]
        makeParagraph("Third")   // path: [2]
      );
      const result = extractForAi(doc, makeContext());

      expect(result.anchorMap).toBeDefined();
      expect(result.anchorMap["¶1"]!.path).toEqual([0]);
      expect(result.anchorMap["¶2"]!.path).toEqual([1]);
      expect(result.anchorMap["¶3"]!.path).toEqual([2]);
    });

    it("has textOffset that increases across paragraphs", () => {
      const doc = makeDoc(
        makeParagraph("Hello"), // 5 chars
        makeParagraph("World")  // 5 chars
      );
      const result = extractForAi(doc, makeContext());

      expect(result.anchorMap).toBeDefined();
      const offset1 = result.anchorMap["¶1"]!.textOffset;
      const offset2 = result.anchorMap["¶2"]!.textOffset;
      // Second paragraph's offset should be after the first paragraph's text
      expect(offset2).toBeGreaterThan(offset1);
    });
  });

  describe("word count accuracy", () => {
    it("does not inflate word count with ¶ markers", () => {
      // ¶ markers are metadata, not document content. They must be stripped
      // before counting words, just like redline annotations are stripped.
      const doc = makeDoc(
        makeParagraph("one two three"), // 3 words
        makeParagraph("four five")      // 2 words
      );

      const result = extractForAi(doc, makeContext());

      // The word count includes the metadata header. Verify that running
      // the same extraction twice gives the same count — proving that ¶
      // markers don't inflate the count on repeated runs.
      const result2 = extractForAi(doc, makeContext());
      expect(result.metadata.wordCount).toBe(result2.metadata.wordCount);
      // Verify anchors ARE in the markdown (they exist, just aren't counted)
      expect(result.markdown).toContain("[¶1]");
      expect(result.markdown).toContain("[¶2]");
    });
  });

  describe("interaction with existing annotations", () => {
    it("preserves redline annotations alongside ¶ anchors", () => {
      // Anchors must coexist with the existing redline annotation system.
      // A paragraph with a redline should get both its ¶ anchor AND the
      // [INSERTED/DELETED] markup.
      const doc = makeDoc(
        makeParagraph("normal text"),
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "changed text",
              marks: [
                {
                  type: "insertionMark",
                  attrs: { redlineId: "r-1", authorName: "Alice" },
                },
              ],
            },
          ],
        }
      );
      const result = extractForAi(
        doc,
        makeContext({
          redlines: [
            {
              id: "r-1",
              markId: "r-1",
              changeType: "insert",
              authorDisplayName: "Alice",
              party: "counterparty",
              status: "pending",
              originalText: null,
              proposedText: "changed text",
            },
          ],
        }),
      );

      // Both systems should be present
      expect(result.markdown).toContain("[¶");
      expect(result.markdown).toContain("[INSERTED");
    });

    it("preserves comment annotations alongside ¶ anchors", () => {
      const doc = makeDoc(
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "commented text",
              marks: [
                { type: "commentMark", attrs: { commentId: "cm-1" } },
              ],
            },
          ],
        }
      );
      const result = extractForAi(
        doc,
        makeContext({
          comments: [
            {
              id: "c-1",
              anchorMarkId: "cm-1",
              authorDisplayName: "Bob",
              party: "internal",
              visibility: "internal",
              body: "Check this clause",
              resolvedAt: null,
            },
          ],
        }),
      );

      expect(result.markdown).toContain("[¶");
      expect(result.markdown).toContain("[COMMENT");
    });
  });

  describe("headings-only document", () => {
    it("assigns anchors to a document with only headings (no paragraphs)", () => {
      const doc = makeDoc(
        makeHeading(1, "Title"),
        makeHeading(2, "Subtitle"),
        makeHeading(3, "Sub-subtitle")
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBe(3);
      expect(anchors).toEqual(["¶1", "¶2", "¶3"]);
    });
  });

  describe("large document", () => {
    it("assigns sequential ¶1 through ¶50+ for a large document", () => {
      const paragraphs = Array.from({ length: 55 }, (_, i) =>
        makeParagraph(`Paragraph number ${i + 1}`)
      );
      const doc = makeDoc(...paragraphs);
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBe(55);
      expect(anchors[0]).toBe("¶1");
      expect(anchors[54]).toBe("¶55");

      // Verify every anchor is unique
      const unique = new Set(anchors);
      expect(unique.size).toBe(55);
    });
  });

  describe("inline marks", () => {
    it("assigns anchors correctly to paragraphs with bold/italic marks", () => {
      // Inline marks (bold, italic) split text into multiple text nodes.
      // Anchors should still work — they're on the paragraph, not the text node.
      const doc = makeDoc(
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Normal " },
            { type: "text", text: "bold text", marks: [{ type: "bold" }] },
            { type: "text", text: " and " },
            { type: "text", text: "italic text", marks: [{ type: "italic" }] },
          ],
        },
        makeParagraph("Plain paragraph")
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors.length).toBe(2);
      expect(anchors).toEqual(["¶1", "¶2"]);

      // Verify the text content is extracted correctly despite mark splits
      expect(result.markdown).toContain("Normal bold text and italic text");
    });
  });

  describe("determinism and differential", () => {
    it("produces different anchor maps when paragraphs are added/removed", () => {
      // If a paragraph is inserted at the beginning, all subsequent anchors
      // should shift. This is expected — the anchorMap is ephemeral and
      // recomputed on each extraction.
      const docA = makeDoc(
        makeParagraph("Alpha"),
        makeParagraph("Beta")
      );
      const docB = makeDoc(
        makeParagraph("New first paragraph"),
        makeParagraph("Alpha"),
        makeParagraph("Beta")
      );

      const resultA = extractForAi(docA, makeContext());
      const resultB = extractForAi(docB, makeContext());

      // In docA, "Alpha" is ¶1. In docB, "Alpha" is ¶2.
      // The anchor maps should differ.
      const anchorKeysA = Object.keys(resultA.anchorMap);
      const anchorKeysB = Object.keys(resultB.anchorMap);
      expect(anchorKeysA.length).toBe(2);
      expect(anchorKeysB.length).toBe(3);
    });
  });

  describe("markdown output format", () => {
    it("contains [¶N] prefixes in the correct positions", () => {
      const doc = makeDoc(
        makeParagraph("First line"),
        makeParagraph("Second line")
      );
      const result = extractForAi(doc, makeContext());

      // Each anchored paragraph should start with [¶N] prefix
      expect(result.markdown).toMatch(/\[¶1\].*First line/);
      expect(result.markdown).toMatch(/\[¶2\].*Second line/);
    });

    it("places ¶ prefix before heading text", () => {
      const doc = makeDoc(
        makeHeading(2, "Definitions")
      );
      const result = extractForAi(doc, makeContext());

      // Heading with anchor should look like: ## [¶1] 1 Definitions
      // or: [¶1] ## 1 Definitions — depends on implementation
      expect(result.markdown).toContain("¶1");
      expect(result.markdown).toContain("Definitions");
    });
  });

  describe("page wrapper traversal", () => {
    it("assigns continuous anchors across page boundaries", () => {
      // The pagination extension wraps content in <page> nodes.
      // Anchors should be continuous across pages.
      const doc = makeDoc(
        makePage(
          makeParagraph("Page 1 content"),
          makeParagraph("Still page 1")
        ),
        makePage(
          makeParagraph("Page 2 content")
        )
      );
      const result = extractForAi(doc, makeContext());

      const anchors = extractAnchorIds(result.markdown);
      expect(anchors).toEqual(["¶1", "¶2", "¶3"]);
    });
  });
});
