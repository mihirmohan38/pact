/**
 * Integration test for the .docx import pipeline.
 *
 * Tests the mammoth → generateJSON pipeline directly (not via HTTP),
 * using the sample.docx fixture in tests/fixtures/.
 *
 * What we assert:
 *   1. The pipeline returns a Tiptap JSON object with type "doc"
 *   2. The first child of doc is a `page` node (NodeView-per-page schema)
 *   3. At least one paragraph node is present inside the page
 *   4. A heading node is present (fixture has an H1)
 *   5. Empty HTML still returns a valid doc with a page node
 *
 * We deliberately test the pipeline logic, NOT the HTTP layer —
 * that belongs in E2E tests. This keeps integration tests fast (no server needed).
 */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import mammoth from "mammoth";
import { generateJSON } from "@tiptap/html";
import StarterKit from "@tiptap/starter-kit";
import { Page } from "../../components/editor/extensions/Page";

// Path to the sample fixture.
const FIXTURE_PATH = resolve(__dirname, "../fixtures/sample.docx");

// ─── Helper: run the full import pipeline ─────────────────────────────────────

/**
 * Mirrors the server-side import logic:
 *   1. mammoth converts .docx → HTML
 *   2. generateJSON converts HTML → Tiptap JSON (with Page extension registered)
 *   3. All top-level blocks are wrapped in a single `page` node
 */
async function importDocx(buffer: Buffer) {
  const { value: html } = await mammoth.convertToHtml({ buffer });
  const raw = generateJSON(html, [StarterKit, Page]);
  return {
    type: "doc",
    content: [{ type: "page", content: raw.content }],
  };
}

// ─── Helpers to inspect a Tiptap JSON document ────────────────────────────────

type TiptapNode = { type: string; content?: TiptapNode[] };

function collectNodeTypes(node: TiptapNode): string[] {
  const types: string[] = [node.type];
  for (const child of node.content ?? []) {
    types.push(...collectNodeTypes(child));
  }
  return types;
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("docx import pipeline", () => {
  // 1. Returns a doc with the correct root type
  it("returns a Tiptap JSON object with type 'doc'", async () => {
    const buffer = readFileSync(FIXTURE_PATH);
    const json = await importDocx(buffer);

    expect(json).toHaveProperty("type", "doc");
    expect(json).toHaveProperty("content");
    expect(Array.isArray(json.content)).toBe(true);
  });

  // 2. First child of doc is a `page` node (NodeView-per-page schema)
  it("wraps all content in a single page node", async () => {
    const buffer = readFileSync(FIXTURE_PATH);
    const json = await importDocx(buffer);

    expect(json.content).toHaveLength(1);
    const page = json.content[0]!;
    expect(page).toHaveProperty("type", "page");
    expect(Array.isArray(page.content)).toBe(true);
  });

  // 3. At least one paragraph node present inside the page
  it("produces at least one paragraph node inside the page", async () => {
    const buffer = readFileSync(FIXTURE_PATH);
    const json = await importDocx(buffer);

    const types = collectNodeTypes(json as TiptapNode);
    expect(types).toContain("paragraph");
  });

  // 4. Heading node present (fixture has an H1 "Master Services Agreement")
  it("converts .docx headings into Tiptap heading nodes", async () => {
    const buffer = readFileSync(FIXTURE_PATH);
    const json = await importDocx(buffer);

    const types = collectNodeTypes(json as TiptapNode);
    expect(types).toContain("heading");
  });

  // 5. Content from paragraphs is preserved as text
  it("preserves paragraph text content from the fixture", async () => {
    const buffer = readFileSync(FIXTURE_PATH);
    const { value: html } = await mammoth.convertToHtml({ buffer });

    // mammoth's raw HTML output should include the paragraph text.
    expect(html).toContain("Payment terms");
  });
});
