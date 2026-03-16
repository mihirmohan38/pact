/**
 * Unit tests for the pagination engine (Page.ts) and paragraph splitting.
 *
 * What we test:
 *   1. ParagraphFormatting attributes — `pageBreak` and `continuation` are
 *      correctly defined with proper defaults and renderHTML behavior.
 *   2. `computeDistribution()` — the pure distribution function that assigns
 *      blocks to pages based on height and pageBreak constraints.
 *   3. `continuation` CSS data attribute rendering via Tiptap's generateHTML.
 *
 * What we DON'T test here:
 *   - DOM-dependent code (findSplitPos, the full repaginate() function).
 *     These require a real browser layout engine and are tested in E2E tests.
 *   - The pagination ProseMirror plugin lifecycle.
 *
 * Run: `pnpm vitest apps/web/tests/unit/pagination.test.ts`
 */

import { describe, it, expect } from "vitest";
import {
  computeDistribution,
  type BlockDescriptor,
} from "../../components/editor/extensions/Page";
import { ParagraphFormatting } from "../../components/editor/extensions/ParagraphFormatting";
import { generateHTML } from "@tiptap/html";
import StarterKit from "@tiptap/starter-kit";

// ─── computeDistribution tests ───────────────────────────────────────────────

describe("computeDistribution", () => {
  const PAGE_HEIGHT = 931; // default A4 usable height

  it("puts all blocks on one page when they fit", () => {
    const blocks: BlockDescriptor[] = [
      { height: 100 },
      { height: 200 },
      { height: 300 },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    expect(result).toEqual([[0, 1, 2]]);
  });

  it("splits blocks across pages when they overflow", () => {
    const blocks: BlockDescriptor[] = [
      { height: 500 },
      { height: 500 },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    expect(result).toEqual([[0], [1]]);
  });

  it("keeps at least one block per page (oversized single block)", () => {
    const blocks: BlockDescriptor[] = [
      { height: 2000 }, // taller than a full page
      { height: 100 },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    // The oversized block stays on page 1 (can't leave a page empty).
    // The second block goes to page 2.
    expect(result).toEqual([[0], [1]]);
  });

  it("handles exact page height boundary", () => {
    const blocks: BlockDescriptor[] = [
      { height: 931 }, // exactly fills one page
      { height: 100 },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    expect(result).toEqual([[0], [1]]);
  });

  it("handles many small blocks across multiple pages", () => {
    // 10 blocks of 200px each = 2000px total = 3 pages
    const blocks: BlockDescriptor[] = Array.from({ length: 10 }, () => ({
      height: 200,
    }));
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    // Page 1: blocks 0-3 (800px), page 2: blocks 4-7 (800px), page 3: blocks 8-9 (400px)
    expect(result).toEqual([[0, 1, 2, 3], [4, 5, 6, 7], [8, 9]]);
  });

  it("handles empty block array", () => {
    const result = computeDistribution([], PAGE_HEIGHT);
    expect(result).toEqual([]);
  });

  it("handles single block", () => {
    const result = computeDistribution([{ height: 100 }], PAGE_HEIGHT);
    expect(result).toEqual([[0]]);
  });

  // ── pageBreak: 'before' tests ─────────────────────────────────────────────

  it("forces a new page when pageBreak is 'before'", () => {
    const blocks: BlockDescriptor[] = [
      { height: 100 },
      { height: 100, pageBreak: "before" },
      { height: 100 },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    // Block 1 forces a page break, so it starts a new page.
    expect(result).toEqual([[0], [1, 2]]);
  });

  it("does not force a break when pageBreak is 'before' on the first block", () => {
    const blocks: BlockDescriptor[] = [
      { height: 100, pageBreak: "before" },
      { height: 100 },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    // First block can't force a break (nothing before it).
    expect(result).toEqual([[0, 1]]);
  });

  it("handles consecutive pageBreak blocks", () => {
    const blocks: BlockDescriptor[] = [
      { height: 100 },
      { height: 100, pageBreak: "before" },
      { height: 100, pageBreak: "before" },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    expect(result).toEqual([[0], [1], [2]]);
  });

  it("pageBreak overrides remaining space (break even with room)", () => {
    const blocks: BlockDescriptor[] = [
      { height: 50 }, // plenty of room left
      { height: 50, pageBreak: "before" },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    expect(result).toEqual([[0], [1]]);
  });

  it("ignores null pageBreak", () => {
    const blocks: BlockDescriptor[] = [
      { height: 100, pageBreak: null },
      { height: 100, pageBreak: null },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    expect(result).toEqual([[0, 1]]);
  });

  it("ignores absent pageBreak (property not set)", () => {
    const blocks: BlockDescriptor[] = [
      { height: 100 }, // pageBreak not set at all
      { height: 100 },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    expect(result).toEqual([[0, 1]]);
  });

  it("combines overflow and pageBreak correctly", () => {
    const blocks: BlockDescriptor[] = [
      { height: 800 },
      { height: 200 }, // would overflow (800 + 200 > 931)
      { height: 100, pageBreak: "before" }, // also has pageBreak
      { height: 100 },
    ];
    const result = computeDistribution(blocks, PAGE_HEIGHT);
    // Block 1 overflows page 1, starts page 2.
    // Block 2 forces a break from page 2, starts page 3.
    expect(result).toEqual([[0], [1], [2, 3]]);
  });
});

// ─── ParagraphFormatting attribute tests ──────────────────────────────────────

describe("ParagraphFormatting attributes", () => {
  // Access the extension's attribute definitions for direct testing.
  const extension = ParagraphFormatting;
  const config = extension.config;

  it("defines pageBreak and continuation attributes with correct defaults", () => {
    // Verify attributes exist by rendering a paragraph with no attrs set
    // and checking that the defaults produce clean HTML (no data attributes,
    // no page-break-related output).
    const extensions = [
      StarterKit.configure({ paragraph: false }),
      ParagraphFormatting,
    ];

    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "text", text: "Default attrs" }],
        },
      ],
    };

    const html = generateHTML(doc, extensions);
    // Default pageBreak (null) and continuation (false) should produce
    // no special HTML attributes.
    expect(html).not.toContain("data-continuation");
    expect(html).not.toContain("pageBreak");
    expect(html).toContain("Default attrs");
  });

  it("renders data-continuation attribute when continuation is true", () => {
    const extensions = [
      StarterKit.configure({ paragraph: false }),
      ParagraphFormatting,
    ];

    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { continuation: true },
          content: [{ type: "text", text: "Continued text" }],
        },
      ],
    };

    const html = generateHTML(doc, extensions);
    expect(html).toContain('data-continuation="true"');
    expect(html).toContain("Continued text");
  });

  it("does not render data-continuation when continuation is false", () => {
    const extensions = [
      StarterKit.configure({ paragraph: false }),
      ParagraphFormatting,
    ];

    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { continuation: false },
          content: [{ type: "text", text: "Normal text" }],
        },
      ],
    };

    const html = generateHTML(doc, extensions);
    expect(html).not.toContain("data-continuation");
  });

  it("suppresses margin-top (spacingBefore) on continuation paragraphs", () => {
    const extensions = [
      StarterKit.configure({ paragraph: false }),
      ParagraphFormatting,
    ];

    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { continuation: true, spacingBefore: 24 },
          content: [{ type: "text", text: "No top margin" }],
        },
      ],
    };

    const html = generateHTML(doc, extensions);
    // Should NOT have margin-top despite spacingBefore being set.
    expect(html).not.toContain("margin-top");
  });

  it("suppresses text-indent (indentHanging) on continuation paragraphs", () => {
    const extensions = [
      StarterKit.configure({ paragraph: false }),
      ParagraphFormatting,
    ];

    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { continuation: true, indentHanging: 36 },
          content: [{ type: "text", text: "No hanging indent" }],
        },
      ],
    };

    const html = generateHTML(doc, extensions);
    // Should NOT have text-indent despite indentHanging being set.
    expect(html).not.toContain("text-indent");
  });

  it("renders margin-top normally when continuation is false", () => {
    const extensions = [
      StarterKit.configure({ paragraph: false }),
      ParagraphFormatting,
    ];

    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { continuation: false, spacingBefore: 24 },
          content: [{ type: "text", text: "Has top margin" }],
        },
      ],
    };

    const html = generateHTML(doc, extensions);
    expect(html).toContain("margin-top: 24px");
  });

  it("renders text-indent normally when continuation is false", () => {
    const extensions = [
      StarterKit.configure({ paragraph: false }),
      ParagraphFormatting,
    ];

    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { continuation: false, indentHanging: 36 },
          content: [{ type: "text", text: "Has hanging indent" }],
        },
      ],
    };

    const html = generateHTML(doc, extensions);
    expect(html).toContain("text-indent: -36px");
  });

  it("does not render pageBreak to HTML (engine-only attribute)", () => {
    const extensions = [
      StarterKit.configure({ paragraph: false }),
      ParagraphFormatting,
    ];

    const doc = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { pageBreak: "before" },
          content: [{ type: "text", text: "After page break" }],
        },
      ],
    };

    const html = generateHTML(doc, extensions);
    // pageBreak should not appear in the rendered HTML at all.
    expect(html).not.toContain("pageBreak");
    expect(html).not.toContain("page-break");
    expect(html).toContain("After page break");
  });
});
