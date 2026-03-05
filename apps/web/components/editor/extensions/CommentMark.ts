/**
 * CommentMark — custom Tiptap Mark that anchors comments to text ranges.
 *
 * Each comment is a Mark on a text range with a `commentId` attribute (UUID).
 * The same UUID is stored in the `comments` table in Postgres. This decoupling
 * means the mark moves with the text (CRDT handles it), while the comment
 * body/threads/visibility live in the database.
 *
 * Multiple comments can overlap on the same text (marks stack). The mark
 * renders as a <span> with the `.comment-mark` CSS class and a data attribute
 * for the comment ID, allowing the UI to highlight commented text and handle
 * click-to-scroll-to-comment behavior.
 *
 * Commands:
 *   - setCommentMark({ commentId }) — applies the mark to the current selection
 *   - unsetCommentMark({ commentId }) — removes a specific comment mark
 */

import { Mark, mergeAttributes } from "@tiptap/core";

export interface CommentMarkOptions {
  HTMLAttributes: Record<string, string>;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    commentMark: {
      /** Apply a comment mark to the current selection. */
      setCommentMark: (attrs: { commentId: string }) => ReturnType;
      /** Remove a specific comment mark by its commentId. */
      unsetCommentMark: (attrs: { commentId: string }) => ReturnType;
    };
  }
}

export const CommentMark = Mark.create<CommentMarkOptions>({
  name: "commentMark",

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      commentId: {
        default: null,
        // Parse from DOM: data-comment-id attribute on <span>.
        parseHTML: (element) => element.getAttribute("data-comment-id"),
        // Render to DOM: data-comment-id attribute on <span>.
        renderHTML: (attributes) => {
          if (!attributes.commentId) return {};
          return { "data-comment-id": attributes.commentId };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: "span[data-comment-id]",
      },
    ];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        class: "comment-mark",
      }),
      0,
    ];
  },

  // Allow multiple comment marks to coexist on the same text range.
  // Without this, applying a second comment mark would remove the first.
  excludes: "",

  // Spans across inline content (bold, italic, links, etc.)
  spanning: true,

  addCommands() {
    return {
      setCommentMark:
        (attrs) =>
        ({ commands }) => {
          return commands.setMark(this.name, attrs);
        },

      unsetCommentMark:
        (attrs) =>
        ({ tr, state, dispatch }) => {
          // Walk all text nodes and remove only the mark with the matching commentId.
          const { doc } = state;
          const markType = state.schema.marks[this.name];
          if (!markType) return false;

          let found = false;
          doc.descendants((node, pos) => {
            if (!node.isText) return;
            const mark = node.marks.find(
              (m) =>
                m.type === markType && m.attrs.commentId === attrs.commentId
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
