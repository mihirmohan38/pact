/**
 * FontFamily — Tiptap extension that adds a `fontFamily` attribute to TextStyle marks.
 *
 * Adds `setFontFamily` and `unsetFontFamily` commands for use by the toolbar
 * font picker and the .docx import pipeline.
 *
 * Values are CSS font-family strings: "Times New Roman", "Calibri", "Arial", etc.
 * The editor CSS (.editor-page-content) applies Lora by default; this attribute
 * overrides it at the inline mark level for specific text runs.
 */

import { Extension } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fontFamily: {
      /** Set font-family on the current selection. */
      setFontFamily: (fontFamily: string) => ReturnType;
      /** Remove font-family from the current selection (revert to editor default). */
      unsetFontFamily: () => ReturnType;
    };
  }
}

export const FontFamily = Extension.create({
  name: "fontFamily",

  addGlobalAttributes() {
    return [
      {
        types: ["textStyle"],
        attributes: {
          fontFamily: {
            default: null,
            renderHTML(attributes) {
              if (!attributes.fontFamily) return {};
              return { style: `font-family: ${attributes.fontFamily}` };
            },
            parseHTML(element) {
              return (element as HTMLElement).style.fontFamily || null;
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setFontFamily:
        (fontFamily: string) =>
        ({ chain }) => {
          return chain().setMark("textStyle", { fontFamily }).run();
        },
      unsetFontFamily:
        () =>
        ({ chain }) => {
          return chain()
            .setMark("textStyle", { fontFamily: null })
            .removeEmptyTextStyle()
            .run();
        },
    };
  },
});
