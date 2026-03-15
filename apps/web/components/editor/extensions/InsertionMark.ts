/**
 * InsertionMark — custom Tiptap Mark for tracked insertions (suggesting mode).
 *
 * When the editor is in "suggesting" mode, any new text the user types is
 * wrapped in this mark. The mark renders as green-highlighted text (matching
 * the TDD spec: bg #dcfce7, text #166534).
 *
 * Each insertion mark carries a `redlineId` (UUID) that maps to a row in the
 * `redlines` table with change_type='insert'. This decouples the mark position
 * (which moves with the text in the CRDT) from the redline metadata in Postgres.
 *
 * Commands:
 *   - setInsertionMark({ redlineId, authorName }) — wraps current selection
 *   - unsetInsertionMark({ redlineId }) — removes a specific insertion mark
 */

import { Mark, mergeAttributes } from "@tiptap/core";

export interface InsertionMarkOptions {
  HTMLAttributes: Record<string, string>;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    insertionMark: {
      setInsertionMark: (attrs: {
        redlineId: string;
        authorName: string;
        groupId?: string | null;
      }) => ReturnType;
      unsetInsertionMark: (attrs: { redlineId: string }) => ReturnType;
    };
  }
}

export const InsertionMark = Mark.create<InsertionMarkOptions>({
  name: "insertionMark",

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      redlineId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-redline-id"),
        renderHTML: (attributes) => {
          if (!attributes.redlineId) return {};
          return { "data-redline-id": attributes.redlineId };
        },
      },
      authorName: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-author-name"),
        renderHTML: (attributes) => {
          if (!attributes.authorName) return {};
          return { "data-author-name": attributes.authorName };
        },
      },
      groupId: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-group-id"),
        renderHTML: (attributes) => {
          if (!attributes.groupId) return {};
          return { "data-group-id": attributes.groupId };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-redline-id].insertion-mark" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: "insertion-mark",
      }),
      0,
    ];
  },

  // Allow coexistence with other marks (comments, deletions, bold, etc.)
  excludes: "",
  spanning: true,

  addCommands() {
    return {
      setInsertionMark:
        (attrs) =>
        ({ commands }) => {
          return commands.setMark(this.name, attrs);
        },

      unsetInsertionMark:
        (attrs) =>
        ({ tr, state, dispatch }) => {
          const { doc } = state;
          const markType = state.schema.marks[this.name];
          if (!markType) return false;

          let found = false;
          doc.descendants((node, pos) => {
            if (!node.isText) return;
            const mark = node.marks.find(
              (m) =>
                m.type === markType &&
                m.attrs.redlineId === attrs.redlineId
            );
            if (mark) {
              found = true;
              if (dispatch) {
                tr.removeMark(pos, pos + node.nodeSize, mark);
              }
            }
          });

          return found;
        },
    };
  },
});
