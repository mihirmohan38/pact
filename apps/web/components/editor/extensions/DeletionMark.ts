/**
 * DeletionMark — custom Tiptap Mark for tracked deletions (suggesting mode).
 *
 * When the editor is in "suggesting" mode and the user deletes text, instead
 * of actually removing it, we wrap the text in this mark. The mark renders as
 * red strikethrough text (bg #fee2e2, text #991b1b, line-through).
 *
 * Each deletion mark carries a `redlineId` (UUID) that maps to a row in the
 * `redlines` table with change_type='delete'.
 *
 * Commands:
 *   - setDeletionMark({ redlineId, authorName }) — wraps current selection/range
 *   - unsetDeletionMark({ redlineId }) — removes a specific deletion mark
 */

import { Mark, mergeAttributes } from "@tiptap/core";

export interface DeletionMarkOptions {
  HTMLAttributes: Record<string, string>;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    deletionMark: {
      setDeletionMark: (attrs: {
        redlineId: string;
        authorName: string;
        groupId?: string | null;
      }) => ReturnType;
      unsetDeletionMark: (attrs: { redlineId: string }) => ReturnType;
    };
  }
}

export const DeletionMark = Mark.create<DeletionMarkOptions>({
  name: "deletionMark",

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
    return [{ tag: "span[data-redline-id].deletion-mark" }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: "deletion-mark",
      }),
      0,
    ];
  },

  excludes: "",
  spanning: true,

  addCommands() {
    return {
      setDeletionMark:
        (attrs) =>
        ({ commands }) => {
          return commands.setMark(this.name, attrs);
        },

      unsetDeletionMark:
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
