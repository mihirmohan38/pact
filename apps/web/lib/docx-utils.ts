/**
 * Shared utilities for .docx import/export.
 */

/**
 * Strips `<div data-type="page">` NodeView wrappers from editor HTML.
 *
 * The Tiptap Page extension renders each page as:
 *   <div data-type="page" class="editor-page">
 *     <div class="editor-page-content">...blocks...</div>
 *   </div>
 *
 * For .docx export, we only want the inner block content — Word handles its
 * own page breaks based on paper size.
 */
export function stripPageWrappers(html: string): string {
  return html.replace(
    /<div[^>]*data-type="page"[^>]*><div[^>]*class="editor-page-content"[^>]*>([\s\S]*?)<\/div><\/div>/g,
    "$1"
  );
}
