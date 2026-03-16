/**
 * Table export round-trip tests.
 *
 * Tests the Tiptap JSON → HTML step via `generateHTML()` to verify that
 * table nodes (imported from .docx) produce correct HTML structure. This
 * is the critical path for export: Tiptap JSON → HTML → .docx (via altChunk).
 *
 * The altChunk behavior itself is already covered by `export-table-derisk.test.ts`.
 * These tests verify the Tiptap → HTML half of the pipeline.
 *
 * We also test a full import → export round-trip: import a .docx with tables,
 * then export it back to HTML and verify the table structure is preserved.
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { generateHTML } from "@tiptap/html";
import StarterKit from "@tiptap/starter-kit";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TextStyle } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import { TableCell } from "../../components/editor/extensions/TableCell";
import { TableHeader } from "../../components/editor/extensions/TableHeader";
import { Page } from "../../components/editor/extensions/Page";
import { ParagraphFormatting } from "../../components/editor/extensions/ParagraphFormatting";
import { FontSize } from "../../components/editor/extensions/FontSize";
import { FontFamily } from "../../components/editor/extensions/FontFamily";
import { CommentMark } from "../../components/editor/extensions/CommentMark";
import { InsertionMark } from "../../components/editor/extensions/InsertionMark";
import { DeletionMark } from "../../components/editor/extensions/DeletionMark";
import { Tab } from "../../components/editor/extensions/Tab";
import { DocxImporter } from "../../lib/docx-importer";
import {
  mapBorderStyle,
  borderDataToStyle,
} from "../../components/editor/extensions/table-utils";

// Minimal extensions for synthetic table JSON (no marks needed).
const tableExtensions = [
  StarterKit,
  Table,
  TableRow,
  TableCell,
  TableHeader,
  Page,
];

// Full extensions for round-trip tests with real imported content.
// Must include every mark type present in the imported JSON (textStyle,
// commentMark, insertionMark, deletionMark) or generateHTML throws.
// StarterKit already includes link and underline — configure it to avoid
// duplicates, then add our custom marks separately.
const fullExtensions = [
  StarterKit,
  Table,
  TableRow,
  TableCell,
  TableHeader,
  Page,
  TextStyle,
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  Color,
  Highlight.configure({ multicolor: true }),
  FontSize,
  FontFamily,
  CommentMark,
  InsertionMark,
  DeletionMark,
  Tab,
];

const PB_FIXTURE_PATH = resolve(__dirname, "../fixtures/prime-broker.docx");
const importer = new DocxImporter();

// ─── Helpers ─────────────────────────────────────────────────────────────────

type TiptapNode = {
  type: string;
  attrs?: Record<string, unknown>;
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
  content?: TiptapNode[];
  text?: string;
};

function findNodes(node: TiptapNode, type: string): TiptapNode[] {
  const results: TiptapNode[] = [];
  if (node.type === type) results.push(node);
  for (const child of node.content ?? []) {
    results.push(...findNodes(child, type));
  }
  return results;
}

function collectTextNodes(node: TiptapNode): string[] {
  if (node.type === "text" && node.text) return [node.text];
  return (node.content ?? []).flatMap(collectTextNodes);
}

// ─── Tests: table-utils helpers ──────────────────────────────────────────────

describe("table-utils — mapBorderStyle", () => {
  it("maps 'single' to 'solid'", () => {
    expect(mapBorderStyle("single")).toBe("solid");
  });

  it("maps 'double' to 'double'", () => {
    expect(mapBorderStyle("double")).toBe("double");
  });

  it("maps 'dashed' to 'dashed'", () => {
    expect(mapBorderStyle("dashed")).toBe("dashed");
  });

  it("maps 'dotted' to 'dotted'", () => {
    expect(mapBorderStyle("dotted")).toBe("dotted");
  });

  it("maps 'none' and 'nil' to 'none'", () => {
    expect(mapBorderStyle("none")).toBe("none");
    expect(mapBorderStyle("nil")).toBe("none");
  });

  it("maps 'thick' to 'solid'", () => {
    expect(mapBorderStyle("thick")).toBe("solid");
  });

  it("maps OOXML compound styles to closest CSS equivalents", () => {
    expect(mapBorderStyle("dashSmallGap")).toBe("dashed");
    expect(mapBorderStyle("dotDash")).toBe("dashed");
    expect(mapBorderStyle("dotDotDash")).toBe("dotted");
    expect(mapBorderStyle("triple")).toBe("double");
    expect(mapBorderStyle("wave")).toBe("solid");
  });

  it("falls back to 'solid' for unknown styles", () => {
    expect(mapBorderStyle("unknownStyle")).toBe("solid");
    expect(mapBorderStyle("")).toBe("solid");
  });
});

describe("table-utils — borderDataToStyle", () => {
  it("converts border data JSON to CSS declarations", () => {
    const data = JSON.stringify({
      top: { style: "single", width: 1, color: "#000000" },
      bottom: { style: "double", width: 2, color: "#FF0000" },
    });
    const css = borderDataToStyle(data);
    expect(css).toContain("border-top: 1pt solid #000000");
    expect(css).toContain("border-bottom: 2pt double #FF0000");
  });

  it("returns empty string for invalid JSON", () => {
    expect(borderDataToStyle("not json")).toBe("");
    expect(borderDataToStyle("{broken")).toBe("");
  });

  it("handles all four sides", () => {
    const data = JSON.stringify({
      top: { style: "single", width: 1, color: "#000" },
      bottom: { style: "single", width: 1, color: "#000" },
      left: { style: "dashed", width: 0.5, color: "#999" },
      right: { style: "dotted", width: 2, color: "#333" },
    });
    const css = borderDataToStyle(data);
    expect(css).toContain("border-top");
    expect(css).toContain("border-bottom");
    expect(css).toContain("border-left");
    expect(css).toContain("border-right");
  });
});

// ─── Tests: generateHTML with table Tiptap JSON ─────────────────────────────

describe("generateHTML — table nodes", () => {
  it("renders a simple table as HTML table elements", () => {
    const doc = {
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
                      content: [{ type: "text", text: "Cell A" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Cell B" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const html = generateHTML(doc, tableExtensions);
    // generateHTML may add attributes on table/td/tr tags.
    expect(html).toContain("<table");
    expect(html).toContain("<tr>");
    expect(html).toContain("<td");
    expect(html).toContain("Cell A");
    expect(html).toContain("Cell B");
    expect(html).toContain("</table>");
  });

  it("renders tableHeader cells as <th> elements", () => {
    const doc = {
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Header 1" }],
                    },
                  ],
                },
                {
                  type: "tableHeader",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Header 2" }],
                    },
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
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Data 1" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Data 2" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const html = generateHTML(doc, tableExtensions);
    // <th> may have attributes like colspan="1" rowspan="1".
    expect(html).toContain("<th");
    expect(html).toContain("Header 1");
    expect(html).toContain("<td");
    expect(html).toContain("Data 1");
  });

  it("renders colspan attribute on cells", () => {
    const doc = {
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
                  attrs: { colspan: 2 },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Merged" }],
                    },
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
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "A" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "B" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const html = generateHTML(doc, tableExtensions);
    expect(html).toContain('colspan="2"');
    expect(html).toContain("Merged");
  });

  it("renders rowspan attribute on cells", () => {
    const doc = {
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
                  attrs: { rowspan: 2 },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Tall" }],
                    },
                  ],
                },
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "R1" }],
                    },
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
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "R2" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const html = generateHTML(doc, tableExtensions);
    expect(html).toContain('rowspan="2"');
    expect(html).toContain("Tall");
  });

  it("renders background color as inline style", () => {
    const doc = {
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
                  attrs: { background: "#FF0000" },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Red cell" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const html = generateHTML(doc, tableExtensions);
    expect(html).toContain("background-color");
    expect(html).toContain("#FF0000");
    expect(html).toContain("Red cell");
  });

  it("renders borderData as inline CSS border properties and data-border attribute", () => {
    const borderData = JSON.stringify({
      top: { style: "single", width: 2, color: "#000000" },
      bottom: { style: "dashed", width: 1, color: "#999999" },
    });

    const doc = {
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
                  attrs: { borderData },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Bordered" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const html = generateHTML(doc, tableExtensions);
    // JSDOM may expand shorthand CSS to longhand properties.
    // Check for the presence of border styling in some form.
    expect(html).toContain("border-top");
    expect(html).toContain("border-bottom");
    expect(html).toContain("solid");
    expect(html).toContain("dashed");
    expect(html).toContain("data-border");
    expect(html).toContain("Bordered");
  });

  it("renders colwidth as style attribute", () => {
    const doc = {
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
                  attrs: { colwidth: [200] },
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "Fixed width" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };

    const html = generateHTML(doc, tableExtensions);
    // Tiptap renders colwidth as a min-width style.
    expect(html).toContain("200");
    expect(html).toContain("Fixed width");
  });
});

// ─── Tests: import → generateHTML round-trip ─────────────────────────────────

describe("Table import → export round-trip (prime-broker)", () => {
  it("imported tables produce HTML table elements in generateHTML output", async () => {
    const buffer = readFileSync(PB_FIXTURE_PATH);
    const { content } = await importer.import(buffer);

    const html = generateHTML(content, fullExtensions);

    // The HTML must contain table elements.
    // The prime-broker table uses header rows (<th>), not data cells (<td>).
    expect(html).toContain("<table");
    expect(html).toContain("<tr>");
    // At least one of <td or <th must be present.
    const hasCells = html.includes("<td") || html.includes("<th");
    expect(hasCells).toBe(true);
    expect(html).toContain("</table>");
  });

  it("cell text content survives the round-trip", async () => {
    const buffer = readFileSync(PB_FIXTURE_PATH);
    const { content } = await importer.import(buffer);

    const cells = [
      ...findNodes(content as TiptapNode, "tableCell"),
      ...findNodes(content as TiptapNode, "tableHeader"),
    ];

    // Find a cell with non-trivial text.
    let sampleText: string | null = null;
    for (const cell of cells) {
      const text = collectTextNodes(cell).join("").trim();
      if (text.length > 3) {
        sampleText = text;
        break;
      }
    }

    expect(sampleText).not.toBeNull();

    // Verify the text appears in the HTML output.
    const html = generateHTML(content, fullExtensions);
    expect(html).toContain(sampleText!);
  });

  it("table count in HTML matches table count in Tiptap JSON", async () => {
    const buffer = readFileSync(PB_FIXTURE_PATH);
    const { content } = await importer.import(buffer);

    const html = generateHTML(content, fullExtensions);

    // Count <table tags in HTML (may have attributes after tag name).
    const htmlTableCount = (html.match(/<table[\s>]/g) ?? []).length;
    const jsonTableCount = findNodes(content as TiptapNode, "table").length;

    expect(htmlTableCount).toBe(jsonTableCount);
  });

  it("colspan attributes survive the round-trip when present", async () => {
    const buffer = readFileSync(PB_FIXTURE_PATH);
    const { content } = await importer.import(buffer);

    const cells = [
      ...findNodes(content as TiptapNode, "tableCell"),
      ...findNodes(content as TiptapNode, "tableHeader"),
    ];
    const colspanCells = cells.filter(
      (c) => c.attrs?.colspan != null && (c.attrs.colspan as number) > 1
    );

    if (colspanCells.length === 0) return; // No colspan in fixture — skip.

    const html = generateHTML(content, fullExtensions);
    // Find colspan values > 1 in the HTML.
    const colspanMatches = html.match(/colspan="(\d+)"/g) ?? [];
    const nonTrivialColspans = colspanMatches.filter(
      (m) => m !== 'colspan="1"'
    );
    expect(nonTrivialColspans.length).toBeGreaterThan(0);
  });

  it("background colors survive the round-trip when present", async () => {
    const buffer = readFileSync(PB_FIXTURE_PATH);
    const { content } = await importer.import(buffer);

    const cells = [
      ...findNodes(content as TiptapNode, "tableCell"),
      ...findNodes(content as TiptapNode, "tableHeader"),
    ];
    const hasBg = cells.some((c) => c.attrs?.background != null);

    if (!hasBg) return; // No backgrounds in fixture — skip.

    const html = generateHTML(content, fullExtensions);
    expect(html).toContain("background-color");
  });

  it("borderData survives the round-trip when present", async () => {
    const buffer = readFileSync(PB_FIXTURE_PATH);
    const { content } = await importer.import(buffer);

    const cells = [
      ...findNodes(content as TiptapNode, "tableCell"),
      ...findNodes(content as TiptapNode, "tableHeader"),
    ];
    const hasBorders = cells.some((c) => c.attrs?.borderData != null);

    if (!hasBorders) return; // No borders in fixture — skip.

    const html = generateHTML(content, fullExtensions);
    expect(html).toContain("data-border");
    expect(html).toContain("border-");
  });
});
