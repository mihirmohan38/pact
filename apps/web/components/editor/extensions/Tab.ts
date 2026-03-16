/**
 * Tab -- inline leaf node representing a tab character.
 *
 * OOXML <w:tab/> elements are common in legal contracts for:
 *   - Signature block alignment (side-by-side "By:" / "Print Name:" fields)
 *   - Numbered list indentation (tab after list number)
 *   - Address block formatting
 *
 * HTML has no native tab-stop concept, so we render tabs as a fixed-width
 * inline-block span. The width (48px default) approximates a standard
 * 0.5-inch tab stop at 96dpi.
 *
 * This is an inline leaf node (no content), parsed from JSON as:
 *   { type: "tab" }
 *
 * The DocxImporter emits these nodes when it encounters <w:tab/> in a run.
 * See `extractRunsFromXml()` in `lib/docx-importer.ts` for the sentinel
 * approach used during import.
 */
import { Node } from "@tiptap/core";

export const Tab = Node.create({
  name: "tab",
  inline: true,
  group: "inline",
  selectable: false,
  // Atom = leaf node with no editable content inside.
  atom: true,

  parseHTML() {
    return [{ tag: 'span[data-type="tab"]' }];
  },

  renderHTML() {
    return [
      "span",
      {
        "data-type": "tab",
        class: "tab-stop",
        style: "display: inline-block; min-width: 48px;",
      },
    ];
  },
});
