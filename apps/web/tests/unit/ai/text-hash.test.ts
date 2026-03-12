// apps/web/tests/unit/ai/text-hash.test.ts
//
// Unit tests for the text-only content hash used for staleness detection.
// Key property: the hash should be stable across Yjs roundtrips and ignore
// marks/formatting, while changing when actual text content changes.

import { describe, it, expect } from "vitest";
import { computeTextHash, extractTextContent } from "../../../lib/ai/hash";
import type { JSONContent } from "@tiptap/core";

// ─── Fixtures ────────────────────────────────────────────────────────────────────

const sampleDoc: JSONContent = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "DEFINITIONS" }],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: "Agreement means this contract." }],
    },
  ],
};

const sampleRedlines = [
  { id: "aaa-111", status: "pending" },
  { id: "bbb-222", status: "accepted" },
];

// ─── extractTextContent ──────────────────────────────────────────────────────────

describe("extractTextContent", () => {
  it("extracts plain text from paragraphs", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Hello world" }],
        },
      ],
    };
    expect(extractTextContent(doc)).toBe("Hello world\n");
  });

  it("includes heading level markers", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Section" }],
        },
      ],
    };
    expect(extractTextContent(doc)).toBe("H2:Section\n");
  });

  it("includes list markers", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Item 1" }],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(extractTextContent(doc)).toBe("UL:Item 1\n");
  });

  it("includes table structure markers", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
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
                      content: [{ type: "text", text: "Cell" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(extractTextContent(doc)).toBe("TABLE:TR:TD:Cell\n");
  });

  it("ignores mark attributes (bold, italic, etc.)", () => {
    const withoutMarks: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Hello" }],
        },
      ],
    };
    const withMarks: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Hello",
              marks: [
                { type: "bold" },
                { type: "italic" },
                { type: "underline" },
              ],
            },
          ],
        },
      ],
    };
    expect(extractTextContent(withoutMarks)).toBe(extractTextContent(withMarks));
  });

  it("ignores comment and redline marks", () => {
    const plain: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Some clause text" }],
        },
      ],
    };
    const withAnnotationMarks: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Some clause text",
              marks: [
                { type: "commentMark", attrs: { commentId: "abc-123" } },
                { type: "insertionMark", attrs: { redlineId: "def-456", authorName: "Jane" } },
              ],
            },
          ],
        },
      ],
    };
    expect(extractTextContent(plain)).toBe(extractTextContent(withAnnotationMarks));
  });

  it("ignores non-semantic node attrs (background, borderData, textAlign)", () => {
    const plain: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Hello" }],
        },
      ],
    };
    const withAttrs: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { textAlign: "center", indent: 2 },
          content: [{ type: "text", text: "Hello" }],
        },
      ],
    };
    expect(extractTextContent(plain)).toBe(extractTextContent(withAttrs));
  });

  it("handles empty doc", () => {
    const emptyDoc: JSONContent = { type: "doc" };
    expect(extractTextContent(emptyDoc)).toBe("");
  });

  it("includes hardBreak and horizontalRule markers", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Before" },
            { type: "hardBreak" },
            { type: "text", text: "After" },
          ],
        },
        { type: "horizontalRule" },
      ],
    };
    expect(extractTextContent(doc)).toBe("BeforeBRAfter\nHR");
  });

  it("includes blockquote marker", () => {
    const doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Quoted" }],
            },
          ],
        },
      ],
    };
    expect(extractTextContent(doc)).toBe("BQ:Quoted\n");
  });
});

// ─── computeTextHash ──────────────────────────────────────────────────────────

describe("computeTextHash", () => {
  it("returns a 16-character hex string", () => {
    const hash = computeTextHash(sampleDoc, sampleRedlines);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
    expect(hash.length).toBe(16);
  });

  it("is deterministic — same inputs produce same hash", () => {
    const hash1 = computeTextHash(sampleDoc, sampleRedlines);
    const hash2 = computeTextHash(sampleDoc, sampleRedlines);
    expect(hash1).toBe(hash2);
  });

  it("is deterministic regardless of redline array order", () => {
    const reversed = [...sampleRedlines].reverse();
    const hash1 = computeTextHash(sampleDoc, sampleRedlines);
    const hash2 = computeTextHash(sampleDoc, reversed);
    expect(hash1).toBe(hash2);
  });

  it("changes when text content changes", () => {
    const modifiedDoc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "DEFINITIONS" }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Agreement means something else." }],
        },
      ],
    };
    const hash1 = computeTextHash(sampleDoc, sampleRedlines);
    const hash2 = computeTextHash(modifiedDoc, sampleRedlines);
    expect(hash1).not.toBe(hash2);
  });

  it("changes when heading level changes", () => {
    const h2Doc: JSONContent = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "DEFINITIONS" }],
        },
        {
          type: "paragraph",
          content: [{ type: "text", text: "Agreement means this contract." }],
        },
      ],
    };
    const hash1 = computeTextHash(sampleDoc, sampleRedlines);
    const hash2 = computeTextHash(h2Doc, sampleRedlines);
    expect(hash1).not.toBe(hash2);
  });

  it("changes when redline status changes", () => {
    const modifiedRedlines = [
      { id: "aaa-111", status: "pending" },
      { id: "bbb-222", status: "rejected" },
    ];
    const hash1 = computeTextHash(sampleDoc, sampleRedlines);
    const hash2 = computeTextHash(sampleDoc, modifiedRedlines);
    expect(hash1).not.toBe(hash2);
  });

  it("does NOT change when marks are added (bold, comments, redlines)", () => {
    const docWithMarks: JSONContent = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [
            {
              type: "text",
              text: "DEFINITIONS",
              marks: [{ type: "bold" }],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Agreement means this contract.",
              marks: [
                { type: "commentMark", attrs: { commentId: "xxx" } },
                { type: "insertionMark", attrs: { redlineId: "yyy" } },
              ],
            },
          ],
        },
      ],
    };
    const hash1 = computeTextHash(sampleDoc, sampleRedlines);
    const hash2 = computeTextHash(docWithMarks, sampleRedlines);
    expect(hash1).toBe(hash2);
  });

  it("does NOT change when non-semantic attrs are added (textAlign, background)", () => {
    const docWithAttrs: JSONContent = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1, textAlign: "center" },
          content: [{ type: "text", text: "DEFINITIONS" }],
        },
        {
          type: "paragraph",
          attrs: { textAlign: "justify", indent: 3 },
          content: [{ type: "text", text: "Agreement means this contract." }],
        },
      ],
    };
    const hash1 = computeTextHash(sampleDoc, sampleRedlines);
    const hash2 = computeTextHash(docWithAttrs, sampleRedlines);
    expect(hash1).toBe(hash2);
  });

  it("handles empty doc", () => {
    const emptyDoc: JSONContent = { type: "doc" };
    const hash = computeTextHash(emptyDoc, []);
    expect(hash).toMatch(/^[0-9a-f]{16}$/);
  });

  it("different table structures produce different hashes", () => {
    const oneCell: JSONContent = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    { type: "paragraph", content: [{ type: "text", text: "AB" }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const twoCells: JSONContent = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    { type: "paragraph", content: [{ type: "text", text: "A" }] },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    { type: "paragraph", content: [{ type: "text", text: "B" }] },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const hash1 = computeTextHash(oneCell, []);
    const hash2 = computeTextHash(twoCells, []);
    expect(hash1).not.toBe(hash2);
  });
});
