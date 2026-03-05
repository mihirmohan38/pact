/**
 * PasteLinkOnSelection — Tiptap extension that converts paste-on-selection
 * into a hyperlink when the clipboard text is a URL.
 *
 * Behavior:
 *   - User selects text (e.g. "click here"), pastes a URL (e.g. "https://example.com")
 *   - Instead of replacing "click here" with the URL, the extension wraps the
 *     selected text in a link: <a href="https://example.com">click here</a>
 *   - If the selection is empty (cursor), the paste proceeds as normal
 *   - If the pasted content is NOT a URL, the paste proceeds as normal (text replacement)
 *
 * This matches the behavior of Google Docs, Notion, and most modern editors.
 */

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

/** Loose URL pattern — matches http(s) and common protocols. */
const URL_REGEX = /^https?:\/\/\S+$/i;

function isUrl(text: string): boolean {
  const trimmed = text.trim();
  if (!URL_REGEX.test(trimmed)) return false;
  try {
    new URL(trimmed);
    return true;
  } catch {
    return false;
  }
}

export const PasteLinkOnSelection = Extension.create({
  name: "pasteLinkOnSelection",

  addProseMirrorPlugins() {
    const editor = this.editor;

    return [
      new Plugin({
        key: new PluginKey("pasteLinkOnSelection"),
        props: {
          handlePaste(_view, event) {
            // Only act when there is a non-empty selection.
            const { from, to, empty } = editor.state.selection;
            if (empty || from === to) return false;

            // Get plain text from clipboard.
            const clipboardText = event.clipboardData?.getData("text/plain");
            if (!clipboardText) return false;

            const trimmed = clipboardText.trim();
            if (!isUrl(trimmed)) return false;

            // It's a URL pasted onto a selection — wrap as link.
            editor
              .chain()
              .focus()
              .extendMarkRange("link")
              .setLink({ href: trimmed })
              .run();

            // Prevent default paste behavior.
            return true;
          },
        },
      }),
    ];
  },
});
