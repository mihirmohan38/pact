/**
 * TableHeader — custom Tiptap Node extension for table header cells with DOCX formatting.
 *
 * Extends the stock @tiptap/extension-table-header to preserve background color
 * and per-side border data imported from .docx files. Identical attribute logic
 * to TableCell.ts — both share the `borderDataToStyle` utility from table-utils.
 *
 * When both attributes are present, their `style` values are merged into a
 * single style string so neither overwrites the other.
 */

import { TableHeader as TiptapTableHeader } from "@tiptap/extension-table-header";
import { borderDataToStyle } from "./table-utils";

export const TableHeader = TiptapTableHeader.extend({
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
