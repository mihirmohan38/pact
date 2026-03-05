/**
 * Page — structural Tiptap node that represents a single A4 page.
 *
 * ── Schema ────────────────────────────────────────────────────────────────────
 *
 *   doc → page+   where   page → block+
 *
 * The `page` node replaces the flat `pageBreak` atom approach. Each page is a
 * fixed-height container. Overflow is hidden by CSS (no 1-frame visual stretch),
 * and the pagination plugin automatically moves overflowing blocks to the next
 * page — or pulls underflowing ones back.
 *
 * ── NodeView ──────────────────────────────────────────────────────────────────
 *
 *   outer DOM:   <div class="editor-page" data-type="page">
 *   contentDOM:  <div class="editor-page-content">
 *
 * The outer div is styled by `.editor-page` in globals.css (height:1123px,
 * overflow:hidden). The last page uses `.editor-page:last-child` to switch to
 * min-height + auto height + overflow:visible so content always has room.
 *
 * ── Pagination plugin ─────────────────────────────────────────────────────────
 *
 * A ProseMirror plugin fires on every view update. It schedules a single
 * requestAnimationFrame and then:
 *
 *   1. For each page, finds the first block whose `getBoundingClientRect().bottom`
 *      exceeds `contentAreaTop + 931px` (the usable content boundary). This uses
 *      absolute viewport-Y positions, so scroll offset does not affect it.
 *      scrollHeight is NOT used: it does not reliably include CSS margin-bottom
 *      on child elements, which caused the page to expand ~10 lines too far.
 *   2. If an overflowing block is found → moves it to the start of the next page
 *      (creates a new page node if needed).
 *   3. If no overflow AND a next page exists → pulls the first block from the
 *      next page if it fits. A 20px oscillation-prevention buffer avoids
 *      an infinite push/pull loop at the boundary.
 *
 * All mutations are dispatched as a single transaction tagged
 * `addToHistory: false` (pagination is derived state, not user action).
 *
 * ── splitPage command ─────────────────────────────────────────────────────────
 *
 * `editor.commands.splitPage()` splits the current page at the cursor:
 *   - All blocks after the cursor move into a new page node.
 *   - Bound to Mod-Enter (same shortcut as the old insertPageBreak).
 *
 * ── Backspace at page boundary ────────────────────────────────────────────────
 *
 * `isolating: true` on the page node prevents ProseMirror's default Backspace
 * from crossing the page boundary, which causes the cursor to get permanently
 * stuck at the start of a non-first page. We add a custom Backspace handler:
 *
 *   Case A — cursor at start of a page that has only one empty block:
 *     Delete the entire page and place the cursor at the end of the previous page.
 *
 *   Case B — cursor at the very start of a non-empty page:
 *     Move the cursor to the end of the previous page without changing any content
 *     (matches Google Docs behaviour).
 *
 * ── Migration ─────────────────────────────────────────────────────────────────
 *
 * On editor `create`, if the first child of doc is not a `page` node, all
 * content is wrapped in one page node. The pagination plugin then splits it
 * across multiple pages on the first render cycle.
 *
 * The repaginate() function also runs the same check on every update cycle
 * because `onCreate` fires before Yjs syncs the stored document — existing
 * contracts with old flat content would bypass the onCreate migration otherwise.
 */

import { Node, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Fragment } from "@tiptap/pm/model";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";

// ─── PagedDocument ────────────────────────────────────────────────────────────
//
// StarterKit's default Document node has `content: "block+"`.
// We replace it with one that requires `page+` so the schema enforces the
// `doc → page+` invariant at the ProseMirror level.
//
// Usage: pass `PagedDocument` to `useEditor` extensions AND set
// `document: false` in StarterKit.configure() to avoid the duplicate name.
//
export const PagedDocument = Node.create({
  name: "doc",
  topNode: true,
  content: "page+",
});

// ─── Declare splitPage command on the Tiptap Commands interface ───────────────

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    page: {
      /**
       * Split the current page at the cursor position, creating a new page node
       * that receives all blocks after the cursor.
       */
      splitPage: () => ReturnType;
    };
  }
}

// ─── Page geometry constants ──────────────────────────────────────────────────

/**
 * Default A4 page height at 96 dpi. Overridden dynamically when a document
 * imports a different page size (e.g., US Letter) via CSS custom properties.
 */
const DEFAULT_PAGE_HEIGHT_PX = 1123;

/**
 * Default usable content height per page.
 * `.editor-page-content` padding: 96px top + 96px bottom = 192px total.
 * Overridden dynamically when page setup imports different margins.
 */
const DEFAULT_PAGE_CONTENT_HEIGHT = DEFAULT_PAGE_HEIGHT_PX - 192; // 931px

/**
 * Read the current page content height from the DOM. If the page setup
 * has been overridden via CSS custom properties, this returns the dynamic
 * value. Otherwise falls back to the default.
 */
function getPageContentHeight(): number {
  if (typeof window === "undefined") return DEFAULT_PAGE_CONTENT_HEIGHT;
  const val = getComputedStyle(document.documentElement).getPropertyValue("--page-content-height");
  if (val) {
    const parsed = parseInt(val, 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_PAGE_CONTENT_HEIGHT;
}

// ─── Pagination plugin key ────────────────────────────────────────────────────

const paginationKey = new PluginKey("pagePagination");

// ─── repaginate ───────────────────────────────────────────────────────────────

/**
 * Runs a full repagination pass over the editor in a single transaction.
 *
 * ── KEY DESIGN: batch, not incremental ──────────────────────────────────────
 * The previous implementation moved one block per requestAnimationFrame, which
 * caused a visible "rapid-scroll" effect on large imports: hundreds of rAF
 * cycles (one DOM mutation each) were needed to distribute a 20-page import
 * from its initial single page to the correct layout.
 *
 * This implementation does the full layout in ONE transaction per rAF:
 *
 *   1. Measure ALL block heights across all pages using getBoundingClientRect()
 *      before any dispatch. Heights are measured once, upfront.
 *   2. Walk blocks in document order, accumulating height. When the accumulated
 *      height exceeds getPageContentHeight() (931px), start a new page.
 *   3. Compare the computed ideal distribution against the current one using
 *      node identity (same ProseMirrorNode object reference). If identical →
 *      layout is stable, return false. No dispatch.
 *   4. If different → build new page nodes and apply a single
 *      `tr.replaceWith(0, doc.content.size, newPageNodes)` transaction.
 *      One DOM mutation = no visible intermediate frames.
 *
 * ── Height measurement ───────────────────────────────────────────────────────
 * We measure block height as `getBoundingClientRect().height + marginBottom`
 * (from getComputedStyle). This is accurate because:
 *   - getBoundingClientRect() includes the border-box height.
 *   - CSS margin-bottom is the inter-block gap and must be counted.
 *   - scrollHeight is NOT used — it excludes CSS margin-bottom on children,
 *     causing the split to fire too late.
 *   - Viewport-Y coordinates are used, so scroll position doesn't matter.
 *
 * ── Oscillation prevention ───────────────────────────────────────────────────
 * Because we compute the full ideal layout in each rAF and compare with node
 * identity, the function is naturally stable: once it produces layout A,
 * the next rAF re-measures and produces layout A again → isStable = true →
 * no dispatch. There's no oscillation because we never move blocks one at a
 * time (which could cause push/pull cycles at boundary conditions).
 *
 * ── Cursor preservation ──────────────────────────────────────────────────────
 * We map the cursor through the transaction using ProseMirror's built-in
 * mapping. If mapping fails (rare edge case at doc boundary), the cursor
 * stays where ProseMirror places it by default.
 *
 * @param view - The ProseMirror EditorView.
 * @returns true if a change was dispatched; false if layout is already stable.
 */
function repaginate(view: EditorView): boolean {
  const { state, dispatch } = view;
  const { doc, schema } = state;

  const pageType = schema.nodes["page"];
  if (!pageType) return false;

  // ── Migration guard ─────────────────────────────────────────────────────
  // `onCreate` fires BEFORE Yjs syncs the remote document. Existing contracts
  // stored with the old flat schema (paragraphs directly in doc) load from Yjs
  // AFTER onCreate, bypassing the migration there. We catch it here on every
  // repaginate cycle — the first rAF after Yjs syncs wraps the content and
  // returns. The next cycle then runs normal pagination.
  if (doc.childCount > 0 && doc.firstChild?.type.name !== "page") {
    const allBlocks: ProseMirrorNode[] = [];
    doc.forEach((node) => allBlocks.push(node));
    const wrappedPage = pageType.create({}, allBlocks);
    const tr = state.tr.replaceWith(0, doc.content.size, Fragment.from(wrappedPage));
    tr.setMeta("addToHistory", false);
    dispatch(tr);
    return true;
  }

  // ── Nested-page migration ────────────────────────────────────────────────
  // If any page contains a child that is itself a `page` node (corrupted
  // state from the old `group: "block"` bug), flatten the entire doc into
  // blocks, wrap in one page, and return. The next rAF cycle will paginate.
  let hasNestedPages = false;
  doc.forEach((pageNode: ProseMirrorNode) => {
    if (pageNode.type.name !== "page") return;
    pageNode.forEach((child: ProseMirrorNode) => {
      if (child.type.name === "page") hasNestedPages = true;
    });
  });

  if (hasNestedPages) {
    const flatBlocks: ProseMirrorNode[] = [];
    const collectBlocks = (node: ProseMirrorNode) => {
      if (node.type.name === "page") {
        node.forEach(collectBlocks);
      } else {
        flatBlocks.push(node);
      }
    };
    doc.forEach(collectBlocks);

    if (flatBlocks.length > 0) {
      const wrappedPage = pageType.create({}, flatBlocks);
      const tr = state.tr.replaceWith(0, doc.content.size, Fragment.from(wrappedPage));
      tr.setMeta("addToHistory", false);
      dispatch(tr);
      return true;
    }
  }

  // ── Collect all page DOM elements ────────────────────────────────────────
  // Use the data-type attribute selector rather than iterating view.dom.children
  // by index — ProseMirror can insert widget decorations (e.g. gapcursor) as
  // siblings of page nodes, which would shift a simple index-based mapping.
  const pageDOMElements = Array.from(
    view.dom.querySelectorAll(":scope > [data-type='page']")
  ) as HTMLElement[];

  // ── Collect ALL blocks across all pages with their measured heights ───────
  //
  // We iterate ALL pages and ALL their blocks in a single pass, measuring DOM
  // layout BEFORE any dispatch. This lets us compute the ideal distribution
  // from a consistent snapshot of the current layout.
  type BlockEntry = {
    node: ProseMirrorNode;
    /** Block height + CSS margin-bottom (the inter-block gap). */
    height: number;
  };

  const allBlocks: BlockEntry[] = [];
  let pageElIdx = 0;
  let notYetLaidOut = false;

  doc.forEach((pageNode: ProseMirrorNode) => {
    if (pageNode.type.name !== "page") return;

    const outerDOM = pageDOMElements[pageElIdx++];
    if (!outerDOM) return;

    // contentDOM is the inner `.editor-page-content` div (the content hole).
    const contentDOM = outerDOM.firstElementChild as HTMLElement | null;
    if (!contentDOM) return;

    // Guard: skip pages not yet laid out by the browser.
    const pageRect = contentDOM.getBoundingClientRect();
    if (pageRect.height === 0) {
      notYetLaidOut = true;
      return;
    }

    const blockEls = Array.from(contentDOM.children) as HTMLElement[];

    pageNode.forEach((blockNode: ProseMirrorNode, _, blockIdx: number) => {
      // Skip nested page nodes — these are invalid (pages should never nest)
      // but may exist from previously corrupted state. The migration guard
      // below will unwrap them on the next cycle.
      if (blockNode.type.name === "page") return;

      const el = blockEls[blockIdx];
      if (!el) return;

      const blockRect = el.getBoundingClientRect();

      // Guard: if the very first block of the first page isn't laid out yet,
      // abort the whole pass. All subsequent measurements would be wrong.
      if (blockRect.height === 0 && allBlocks.length === 0) {
        notYetLaidOut = true;
        return;
      }

      // Include CSS margin-bottom — this is the gap between blocks and MUST be
      // counted. getComputedStyle forces a layout reflow, but we're inside a
      // rAF so this is safe. scrollHeight omits this margin; getBoundingClientRect
      // does not include it either — hence the explicit getComputedStyle call.
      const marginBottom = parseFloat(window.getComputedStyle(el).marginBottom) || 0;
      allBlocks.push({ node: blockNode, height: blockRect.height + marginBottom });
    });
  });

  if (notYetLaidOut || allBlocks.length === 0) return false;

  // ── Compute ideal page distribution ──────────────────────────────────────
  //
  // Walk blocks in document order, accumulating content height. When adding
  // the next block would overflow getPageContentHeight() (931px), close the
  // current page and start a new one. A page must always have at least one
  // block (avoids creating empty pages).
  //
  // A 20px oscillation buffer is NOT needed here (unlike the old single-move
  // approach). Because we compute the full ideal layout from a DOM snapshot
  // and apply it atomically, there's no block that oscillates between pages
  // across consecutive rAF cycles — the layout stabilises in 1–2 passes.
  const targetPages: ProseMirrorNode[][] = [];
  let currentPageBlocks: ProseMirrorNode[] = [];
  let currentHeight = 0;

  for (const { node, height } of allBlocks) {
    const wouldOverflow =
      currentHeight + height > getPageContentHeight() && currentPageBlocks.length > 0;

    if (wouldOverflow) {
      targetPages.push(currentPageBlocks);
      currentPageBlocks = [node];
      currentHeight = height;
    } else {
      currentPageBlocks.push(node);
      currentHeight += height;
    }
  }
  if (currentPageBlocks.length > 0) {
    targetPages.push(currentPageBlocks);
  }

  // ── Stable check — compare current distribution with computed target ──────
  //
  // We compare using ProseMirrorNode object identity. The blocks in `allBlocks`
  // are direct references to the nodes in `state.doc`, so if the distribution
  // hasn't changed, every `targetPages[i][j] === state.doc.child(i).child(j)`.
  // This is O(total_blocks) but we're already O(total_blocks) from measurement.
  let isStable = doc.childCount === targetPages.length;

  if (isStable) {
    let pageIdx = 0;
    doc.forEach((pageNode: ProseMirrorNode) => {
      if (!isStable || pageNode.type.name !== "page") return;
      const target = targetPages[pageIdx++];
      if (!target || pageNode.childCount !== target.length) {
        isStable = false;
        return;
      }
      for (let i = 0; i < pageNode.childCount; i++) {
        if (pageNode.child(i) !== target[i]) {
          isStable = false;
          return;
        }
      }
    });
  }

  if (isStable) return false; // layout already correct — no dispatch

  // ── Apply as a single transaction ─────────────────────────────────────────
  //
  // Build new page nodes from the computed distribution. Block nodes are the
  // same ProseMirrorNode instances from the current doc (immutable, shared by
  // reference) — we only create new page wrapper nodes.
  //
  // `tr.replaceWith(0, doc.content.size, Fragment.from(newPageNodes))` replaces
  // ALL pages in one step. One transaction = one DOM update = no visible
  // intermediate frames, regardless of how many pages need to be created.
  const cursorPos = state.selection.from;

  const newPageNodes = targetPages.map((blocks) =>
    pageType.create({}, Fragment.from(blocks))
  );

  const tr = state.tr.replaceWith(
    0,
    doc.content.size,
    Fragment.from(newPageNodes)
  );
  tr.setMeta("addToHistory", false);

  // Map the cursor position through the transaction to keep it on the same
  // content. If the resolve fails (doc boundary edge case), ProseMirror's
  // default mapping is used.
  try {
    const mappedPos = tr.mapping.map(cursorPos);
    tr.setSelection(TextSelection.near(tr.doc.resolve(mappedPos)));
  } catch {
    // Leave cursor at ProseMirror's auto-mapped position.
  }

  dispatch(tr);
  return true;
}

// ─── Pagination ProseMirror plugin ────────────────────────────────────────────

/**
 * Creates the ProseMirror plugin that drives automatic repagination.
 *
 * Schedules a requestAnimationFrame on every editor update, coalescing rapid
 * keystrokes into a single measurement pass. The rAF fires after the browser
 * has laid out the new content, so getBoundingClientRect() returns real values.
 *
 * repaginate() now handles the full layout in one transaction per rAF cycle
 * (see its docstring for details). It returns `true` when it dispatched a
 * change and `false` when the layout is already stable. The plugin doesn't
 * need to loop — repaginate handles everything atomically. The next editor
 * update will schedule another rAF, which will find the layout stable and
 * return false, completing the cycle.
 */
function createPaginationPlugin() {
  let rafHandle: number | null = null;

  return new Plugin({
    key: paginationKey,

    view() {
      return {
        update(view) {
          if (rafHandle !== null) {
            cancelAnimationFrame(rafHandle);
          }
          rafHandle = requestAnimationFrame(() => {
            rafHandle = null;
            if (!view.isDestroyed) {
              repaginate(view);
            }
          });
        },
        destroy() {
          if (rafHandle !== null) {
            cancelAnimationFrame(rafHandle);
            rafHandle = null;
          }
        },
      };
    },
  });
}

// ─── Page Node extension ──────────────────────────────────────────────────────

export const Page = Node.create({
  name: "page",

  // No `group` — page is matched by name in PagedDocument's `content: "page+"`.
  // Do NOT add `group: "block"` here: page's own content is `block+`, so
  // putting page in the block group would let pages nest inside pages,
  // causing recursive nesting on every repagination cycle.

  // A page must contain at least one block node.
  content: "block+",

  // The user cannot select or drag the page container itself; only its content.
  selectable: false,
  draggable: false,

  // isolating: true prevents ProseMirror's default keyboard handlers from
  // crossing the page boundary (e.g. default Backspace at page 2 start would
  // try to join page 2 into page 1, which we do not want). We handle the
  // boundary case explicitly in addKeyboardShortcuts below.
  isolating: true,

  parseHTML() {
    return [{ tag: 'div[data-type="page"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      mergeAttributes(HTMLAttributes, { "data-type": "page", class: "editor-page" }),
      // contentDOM — Tiptap renders the page's child nodes into this inner div.
      ["div", { class: "editor-page-content" }, 0],
    ];
  },

  // ── Commands ─────────────────────────────────────────────────────────────

  addCommands() {
    return {
      /**
       * splitPage — splits the current page at the cursor position.
       *
       * Finds the `page` node containing the cursor, then moves all blocks
       * that come after the cursor into a new `page` node inserted immediately
       * after the current one.
       *
       * If the cursor is at the very end of a page (or inside the last block),
       * a new empty page is created with a single empty paragraph (matches
       * Google Docs Ctrl+Enter behaviour).
       */
      splitPage:
        () =>
        ({ state, dispatch }) => {
          const { doc, schema, selection, tr } = state;
          const pageType = schema.nodes["page"];
          const paragraphType = schema.nodes["paragraph"];
          if (!pageType || !paragraphType) return false;

          const { $from } = selection;

          // Walk up the ancestor chain to find the page node.
          let pageDepth = -1;
          for (let d = $from.depth; d >= 0; d--) {
            if ($from.node(d).type.name === "page") {
              pageDepth = d;
              break;
            }
          }
          if (pageDepth === -1) return false;

          const pageNode = $from.node(pageDepth);
          const pagePos = $from.before(pageDepth);
          const pageContentStart = pagePos + 1; // after page open token

          // Cursor position relative to the start of this page's content.
          const cursorPosInPage = $from.pos - pageContentStart;

          // Classify each block as before or after the cursor.
          const blocksBeforeCursor: ProseMirrorNode[] = [];
          const blocksAfterCursor: ProseMirrorNode[] = [];

          let offset = 0;
          pageNode.forEach((blockNode) => {
            const blockEnd = offset + blockNode.nodeSize;
            if (blockEnd <= cursorPosInPage) {
              blocksBeforeCursor.push(blockNode);
            } else if (offset >= cursorPosInPage) {
              blocksAfterCursor.push(blockNode);
            } else {
              // Cursor is inside this block — keep it on the current page and
              // start the new page with a fresh empty paragraph.
              blocksBeforeCursor.push(blockNode);
            }
            offset += blockNode.nodeSize;
          });

          const newPageContent =
            blocksAfterCursor.length > 0
              ? blocksAfterCursor
              : [paragraphType.create()];

          const newPage = pageType.create({}, newPageContent);

          const keptContent =
            blocksBeforeCursor.length > 0
              ? blocksBeforeCursor
              : [paragraphType.create()];

          const replacementPage = pageType.create({}, keptContent);
          const pageEnd = pagePos + pageNode.nodeSize;

          let transaction = tr.replaceWith(pagePos, pageEnd, replacementPage);
          const newPageInsertPos = pagePos + replacementPage.nodeSize;
          transaction = transaction.insert(newPageInsertPos, newPage);

          // Place cursor at the start of the new page's first block.
          transaction = transaction.setSelection(
            TextSelection.near(
              transaction.doc.resolve(newPageInsertPos + 2) // +1 page open, +1 block open
            )
          );

          if (dispatch) dispatch(transaction);
          return true;
        },
    };
  },

  // ── Keyboard shortcuts ────────────────────────────────────────────────────

  addKeyboardShortcuts() {
    return {
      // Mod-Enter = Cmd+Enter on Mac, Ctrl+Enter on Win/Linux.
      "Mod-Enter": () => this.editor.commands.splitPage(),

      /**
       * Backspace — handle the "stuck cursor" case caused by isolating:true.
       *
       * isolating:true blocks ProseMirror's default Backspace from crossing
       * page boundaries. Without this handler, the cursor gets permanently
       * stuck at the start of any non-first page.
       *
       * We only intercept when the cursor is collapsed AND at the very first
       * valid text position of a non-first page. In all other positions we
       * return false and let ProseMirror handle it normally.
       *
       * Case A — page has one empty block:
       *   Delete the page entirely, cursor → end of previous page.
       *
       * Case B — page has content:
       *   Move cursor to end of previous page without deleting (Google Docs
       *   behaviour: Backspace at page start = jump back, not merge).
       */
      Backspace: () => {
        const { state } = this.editor.view;
        const { selection, doc, tr } = state;
        const { $from, empty } = selection;

        // Only intercept collapsed (non-range) selections.
        if (!empty) return false;

        // Find the page node containing the cursor.
        let pageDepth = -1;
        for (let d = $from.depth; d >= 0; d--) {
          if ($from.node(d).type.name === "page") {
            pageDepth = d;
            break;
          }
        }
        if (pageDepth === -1) return false;

        const pagePos = $from.before(pageDepth);

        // If this is the first page in the document, nothing precedes it.
        if (pagePos === 0) return false;

        // Check whether the cursor is at the very first valid text position
        // inside this page. We find that position by resolving the position
        // immediately after the page open token and asking TextSelection for
        // the nearest forward position.
        const $pageOpen = doc.resolve(pagePos + 1);
        const firstPosInPage = TextSelection.near($pageOpen, 1).from;
        if ($from.pos !== firstPosInPage) return false;

        // Confirm the previous sibling is a page node.
        const $atPageStart = doc.resolve(pagePos);
        const prevPageNode = $atPageStart.nodeBefore;
        if (!prevPageNode || prevPageNode.type.name !== "page") return false;

        const prevPagePos = pagePos - prevPageNode.nodeSize;

        // Position of the last content slot in the previous page
        // (just before the previous page's close token).
        const endOfPrevContent = prevPagePos + prevPageNode.nodeSize - 1;

        const pageNode = $from.node(pageDepth);

        // Case A: this page has only one block and that block is empty.
        // Delete the entire page and jump cursor to end of previous page.
        const hasOnlyEmptyBlock =
          pageNode.childCount === 1 && pageNode.firstChild!.childCount === 0;

        if (hasOnlyEmptyBlock) {
          let transaction = tr.delete(pagePos, pagePos + pageNode.nodeSize);
          // prevPageNode positions are unaffected (the deletion is after them).
          const $end = transaction.doc.resolve(endOfPrevContent);
          transaction = transaction.setSelection(TextSelection.near($end, -1));
          this.editor.view.dispatch(transaction);
          return true;
        }

        // Case B: page has content. Move cursor to end of previous page only
        // — do not merge or delete content.
        const $end = doc.resolve(endOfPrevContent);
        const newSel = TextSelection.near($end, -1);
        this.editor.view.dispatch(tr.setSelection(newSel));
        return true;
      },
    };
  },

  // ── Pagination plugin ─────────────────────────────────────────────────────

  addProseMirrorPlugins() {
    return [createPaginationPlugin()];
  },
});
