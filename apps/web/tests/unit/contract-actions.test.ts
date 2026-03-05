/**
 * Unit tests for contract actions utilities.
 *
 * Tests:
 *   1. stripPageWrappers — removes page NodeView wrappers from editor HTML
 *   2. stripPageWrappers — handles content with no page wrappers (passthrough)
 *   3. stripPageWrappers — handles multiple pages
 *   4. stripPageWrappers — handles empty content within pages
 *   5. stripPageWrappers — preserves non-page div elements
 */

import { describe, it, expect } from "vitest";
import { stripPageWrappers } from "../../lib/docx-utils";

describe("stripPageWrappers", () => {
  it("removes a single page wrapper, preserving inner content", () => {
    const input =
      '<div data-type="page" class="editor-page"><div class="editor-page-content"><p>Hello world</p></div></div>';
    const result = stripPageWrappers(input);
    expect(result).toBe("<p>Hello world</p>");
  });

  it("passes through HTML with no page wrappers unchanged", () => {
    const input = "<p>No pages here</p><h1>Title</h1>";
    const result = stripPageWrappers(input);
    expect(result).toBe(input);
  });

  it("handles multiple page wrappers", () => {
    const input =
      '<div data-type="page" class="editor-page"><div class="editor-page-content"><p>Page 1</p></div></div>' +
      '<div data-type="page" class="editor-page"><div class="editor-page-content"><p>Page 2</p></div></div>';
    const result = stripPageWrappers(input);
    expect(result).toBe("<p>Page 1</p><p>Page 2</p>");
  });

  it("handles empty page content", () => {
    const input =
      '<div data-type="page" class="editor-page"><div class="editor-page-content"></div></div>';
    const result = stripPageWrappers(input);
    expect(result).toBe("");
  });

  it("preserves non-page div elements", () => {
    const input =
      '<div class="wrapper"><p>Keep me</p></div>' +
      '<div data-type="page" class="editor-page"><div class="editor-page-content"><p>Unwrap me</p></div></div>';
    const result = stripPageWrappers(input);
    expect(result).toBe(
      '<div class="wrapper"><p>Keep me</p></div><p>Unwrap me</p>'
    );
  });
});
