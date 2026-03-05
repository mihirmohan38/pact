/**
 * ParagraphFormatting — a full Paragraph node replacement for the Pact editor.
 *
 * ── Why a custom Paragraph node ─────────────────────────────────────────────
 * Tiptap's stock Paragraph (from StarterKit / @tiptap/extension-paragraph) has
 * no formatting attributes. Word documents carry per-paragraph formatting
 * (line height, spacing before/after, paragraph-level font size) that we need
 * to preserve for faithful contract rendering.
 *
 * Rather than extending `@tiptap/extension-paragraph` (not a directly-installed
 * package; it lives inside StarterKit's bundle), we declare an equivalent
 * Paragraph node from scratch using `Node.create`. The schema, parseHTML,
 * renderHTML, and keyboard shortcuts are identical to Tiptap's built-in
 * Paragraph — we only add the extra attributes.
 *
 * ── Registration ─────────────────────────────────────────────────────────────
 * In ContractEditor: add `paragraph: false` to `StarterKit.configure()` to
 * disable the built-in Paragraph, then include `ParagraphFormatting` in the
 * extensions array. Do the same in `GENERATE_JSON_EXTENSIONS` in docx-importer.ts.
 *
 * ── Attributes ───────────────────────────────────────────────────────────────
 *
 * lineHeight    CSS line-height string, e.g. "1.15", "2". Derived from OOXML
 *               <w:spacing w:line="..." w:lineRule="auto"> (line ÷ 240).
 *               null = use the editor canvas default (currently 1.75 in CSS).
 *
 * spacingBefore CSS margin-top in px. From <w:spacing w:before="..."> (twips ÷ 20
 *               = pt, then × 1.333 = px at 96dpi). null = no override.
 *
 * spacingAfter  CSS margin-bottom in px. From <w:spacing w:after="..."> (same
 *               conversion). When set, overrides the global
 *               `.editor-page-content p { margin-bottom: 12px }` CSS rule.
 *
 * fontSize      CSS font-size string, e.g. "12pt", "14pt". Paragraph-level
 *               default from <w:pPr><w:rPr><w:sz>. Half-points ÷ 2 = pt.
 *               null = use the editor canvas default (16px). Inline runs can
 *               further override this via the FontSize extension on TextStyle.
 *
 * ── textAlign is NOT here ────────────────────────────────────────────────────
 * Text alignment is managed by @tiptap/extension-text-align (already in the
 * editor). It registers its own `textAlign` attribute on paragraph and heading
 * nodes. No duplication needed here.
 *
 * ── Storage ──────────────────────────────────────────────────────────────────
 * All attrs live in Tiptap/ProseMirror JSON → Yjs CRDT state. No DB columns needed.
 */

import { Node, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    paragraphFormatting: {
      /** Set line-height on the current paragraph(s). Pass null to reset to CSS default. */
      setLineSpacing: (lineHeight: string | null) => ReturnType;
    };
  }
}

export const ParagraphFormatting = Node.create({
  name: "paragraph",
  priority: 1000,
  group: "block",
  content: "inline*",

  addAttributes() {
    return {
      lineHeight: {
        default: null,
        renderHTML(attrs: Record<string, unknown>) {
          if (!attrs.lineHeight) return {};
          return { style: `line-height: ${attrs.lineHeight}` };
        },
        parseHTML(element: HTMLElement) {
          return element.style.lineHeight || null;
        },
      },

      spacingBefore: {
        default: null,
        renderHTML(attrs: Record<string, unknown>) {
          if (attrs.spacingBefore === null || attrs.spacingBefore === undefined)
            return {};
          return { style: `margin-top: ${attrs.spacingBefore}px` };
        },
        parseHTML(element: HTMLElement) {
          const mt = element.style.marginTop;
          return mt ? parseInt(mt, 10) : null;
        },
      },

      spacingAfter: {
        default: null,
        renderHTML(attrs: Record<string, unknown>) {
          if (attrs.spacingAfter === null || attrs.spacingAfter === undefined)
            return {};
          return { style: `margin-bottom: ${attrs.spacingAfter}px` };
        },
        parseHTML(element: HTMLElement) {
          const mb = element.style.marginBottom;
          return mb ? parseInt(mb, 10) : null;
        },
      },

      fontSize: {
        default: null,
        renderHTML(attrs: Record<string, unknown>) {
          if (!attrs.fontSize) return {};
          return { style: `font-size: ${attrs.fontSize}` };
        },
        parseHTML(element: HTMLElement) {
          return element.style.fontSize || null;
        },
      },

      /**
       * Left indentation in CSS px (from OOXML <w:ind w:left="..."/>).
       * Applied as padding-left. Combined with indentHanging for the classic
       * "number on left, text wraps to indent" layout of legal contracts.
       */
      indentLeft: {
        default: null,
        renderHTML(attrs: Record<string, unknown>) {
          if (attrs.indentLeft === null || attrs.indentLeft === undefined)
            return {};
          return { style: `padding-left: ${attrs.indentLeft}px` };
        },
        parseHTML(element: HTMLElement) {
          const pl = element.style.paddingLeft;
          return pl ? parseInt(pl, 10) : null;
        },
      },

      /**
       * Hanging indent depth in CSS px (from OOXML <w:ind w:hanging="..."/>).
       * Applied as text-indent: -Npx. Must be paired with indentLeft:
       *   padding-left: L px  +  text-indent: -H px
       *   → first line starts at (L − H) px, subsequent lines at L px.
       */
      indentHanging: {
        default: null,
        renderHTML(attrs: Record<string, unknown>) {
          if (attrs.indentHanging === null || attrs.indentHanging === undefined)
            return {};
          return { style: `text-indent: -${attrs.indentHanging}px` };
        },
        parseHTML(element: HTMLElement) {
          const ti = element.style.textIndent;
          if (!ti) return null;
          const px = parseFloat(ti);
          return isNaN(px) ? null : Math.abs(px);
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: "p" }];
  },

  renderHTML({ HTMLAttributes }: { HTMLAttributes: Record<string, unknown> }) {
    return ["p", mergeAttributes(HTMLAttributes), 0];
  },

  addCommands() {
    return {
      setLineSpacing:
        (lineHeight: string | null) =>
        ({ commands }) => {
          return commands.updateAttributes("paragraph", { lineHeight });
        },
    };
  },

  addKeyboardShortcuts() {
    return {
      // Mod-Enter splits the page (handled by the Page extension), not a paragraph.
      // Enter creates a new paragraph — Tiptap's default behaviour covers this;
      // we don't need to override it.
    };
  },
});
