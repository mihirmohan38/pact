/**
 * FontSize — Tiptap extension that adds a `fontSize` attribute to TextStyle marks.
 *
 * TextStyle is Pact's base inline mark for arbitrary CSS properties (it is also
 * used by the Color, Highlight, and FontFamily extensions). FontSize registers a
 * `fontSize` global attribute on the `textStyle` mark type.
 *
 * Commands:
 *   - setFontSize("12pt") — set font size on current selection
 *   - unsetFontSize()     — remove font size (revert to paragraph/editor default)
 *
 * Values are CSS strings (e.g. "12pt", "16px"). Using "pt" for .docx imports
 * keeps units faithful to the source document.
 */

import { Extension } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    fontSize: {
      setFontSize: (fontSize: string) => ReturnType;
      unsetFontSize: () => ReturnType;
    };
  }
}

export const FontSize = Extension.create({
  name: "fontSize",

  addGlobalAttributes() {
    return [
      {
        types: ["textStyle"],
        attributes: {
          fontSize: {
            default: null,
            renderHTML(attributes) {
              if (!attributes.fontSize) return {};
              return { style: `font-size: ${attributes.fontSize}` };
            },
            parseHTML(element) {
              return (element as HTMLElement).style.fontSize || null;
            },
          },
        },
      },
    ];
  },

  addCommands() {
    return {
      setFontSize:
        (fontSize: string) =>
        ({ chain }) => {
          return chain().setMark("textStyle", { fontSize }).run();
        },
      unsetFontSize:
        () =>
        ({ chain }) => {
          return chain()
            .setMark("textStyle", { fontSize: null })
            .removeEmptyTextStyle()
            .run();
        },
    };
  },
});
