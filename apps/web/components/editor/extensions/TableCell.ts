/**
 * TableCell — custom Tiptap Node extension for table cells with DOCX formatting.
 *
 * Extends the stock @tiptap/extension-table-cell to preserve background color
 * and per-side border data imported from .docx files. The `background` attribute
 * maps to CSS `background-color`, while `borderData` stores a JSON blob of
 * OOXML border metadata that is converted to CSS border declarations on render.
 *
 * When both attributes are present, their `style` values are merged into a
 * single style string so neither overwrites the other.
 */

import { TableCell as TiptapTableCell } from "@tiptap/extension-table-cell";
import { borderDataToStyle } from "./table-utils";

export const TableCell = TiptapTableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),

      background: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.style.backgroundColor || null,
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes.background) return {};
          return { style: `background-color: ${attributes.background}` };
        },
      },

      borderData: {
        default: null,
        parseHTML: (element: HTMLElement) =>
          element.getAttribute("data-border") || null,
        renderHTML: (attributes: Record<string, unknown>) => {
          if (!attributes.borderData) return {};
          const style = borderDataToStyle(attributes.borderData as string);
          if (!style) return {};
          return { style, "data-border": attributes.borderData as string };
        },
      },
    };
  },
});
