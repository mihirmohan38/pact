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

/** A4 page height at 96 dpi. Both the CSS height and scrollHeight threshold. */
const PAGE_HEIGHT_PX = 1123;

/**
 * Usable content height per page — used for the split-point calculation.
 * `.editor-page-content` padding: 96px top + 96px bottom = 192px total.
 */
const PAGE_CONTENT_HEIGHT = PAGE_HEIGHT_PX - 192; // 931px

// ─── Pagination plugin key ────────────────────────────────────────────────────

const paginationKey = new PluginKey("pagePagination");

// ─── repaginate ───────────────────────────────────────────────────────────────

/**
 * Runs one full repagination pass over the editor.
 *
 * KEY DESIGN: overflow is detected using `getBoundingClientRect().bottom`
 * comparisons, NOT scrollHeight. The reason: scrollHeight does not reliably
 * include CSS `margin-bottom` on child elements across all browsers. With
 * paragraphs at 28px line-height + 12px margin-bottom, scrollHeight
 * underestimates the real content height by 12px × N, causing the split to
 * fire ~10 lines late. Block bottom positions (viewport-Y coordinates) are
 * always accurate because they reflect the actual rendered layout.
 *
 * Page DOM elements are found with `querySelectorAll('[data-type="page"]')`
 * rather than by index from `view.dom.children`. This makes the lookup robust
 * against ProseMirror inserting extra elements (e.g. gapcursor widget
 * decorations) that would otherwise shift the index mapping.
 *
 * @param view - The ProseMirror EditorView
 */
function repaginate(view: EditorView): void {
  const { state, dispatch } = view;
  const { doc, schema } = state;

  const pageType = schema.nodes["page"];
  if (!pageType) return;

  // ── Migration guard ─────────────────────────────────────────────────────
  // `onCreate` fires BEFORE Yjs syncs the remote document. This means existing
  // contracts stored with the old flat schema (paragraphs directly in doc)
  // load from Yjs AFTER onCreate, bypassing the migration there.
  //
  // We therefore also check here, on every repaginate cycle. As soon as Yjs
  // loads old-format content, the first rAF cycle catches it, wraps everything
  // in one page node, and returns. The next cycle then runs normal pagination.
  if (doc.childCount > 0 && doc.firstChild?.type.name !== "page") {
    const allBlocks: ProseMirrorNode[] = [];
    doc.forEach((node) => allBlocks.push(node));
    const wrappedPage = pageType.create({}, allBlocks);
    const tr = state.tr.replaceWith(0, doc.content.size, wrappedPage);
    tr.setMeta("addToHistory", false);
    dispatch(tr);
    return; // next rAF cycle handles pagination
  }

  // ── Build pageEntries ────────────────────────────────────────────────────
  //
  // We use querySelectorAll(':scope > [data-type="page"]') instead of iterating
  // view.dom.children by index. ProseMirror can insert widget decorations (e.g.
  // the gapcursor element) as siblings of page nodes, which would shift a
  // simple index-based mapping and cause repaginate to measure the wrong DOM
  // element. The attribute selector finds only real page outer-divs.
  const pageDOMElements = Array.from(
    view.dom.querySelectorAll(":scope > [data-type='page']")
  ) as HTMLElement[];

  type PageEntry = {
    node: ProseMirrorNode;
    pos: number;
    contentDOM: HTMLElement;
    blockEls: HTMLElement[];
    /** Viewport-Y of the top of the usable text area (after 96px top padding). */
    contentAreaTop: number;
    /** Viewport-Y of the bottom of the usable text area (contentAreaTop + 931px). */
    contentAreaBottom: number;
  };

  const pageEntries: PageEntry[] = [];
  let pageElIdx = 0;

  doc.forEach((node: ProseMirrorNode, pos: number) => {
    if (node.type.name !== "page") return;
    const outerDOM = pageDOMElements[pageElIdx++];
    if (!outerDOM) return;
    // contentDOM is the inner `.editor-page-content` div (the content hole).
    const contentDOM = outerDOM.firstElementChild as HTMLElement | null;
    if (!contentDOM) return;

    // Guard: skip pages not yet laid out. With padding: 96px top/bottom the
    // contentDOM is at least 192px tall once the browser has laid it out.
    const rect = contentDOM.getBoundingClientRect();
    if (rect.height === 0) return;

    const contentAreaTop = rect.top + 96; // skip top padding
    const contentAreaBottom = contentAreaTop + PAGE_CONTENT_HEIGHT; // + 931px
    const blockEls = Array.from(contentDOM.children) as HTMLElement[];

    pageEntries.push({ node, pos, contentDOM, blockEls, contentAreaTop, contentAreaBottom });
  });

  if (pageEntries.length === 0) return;

  for (let i = 0; i < pageEntries.length; i++) {
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const { node: pageNode, pos: pagePos, blockEls, contentAreaTop, contentAreaBottom } =
      pageEntries[i]!;
    const isLastPage = i === pageEntries.length - 1;

    if (blockEls.length === 0) continue;

    // Guard: first block not yet laid out.
    if (blockEls[0]!.getBoundingClientRect().height === 0) return;

    // ── A) Overflow: move the first overflowing block to the next page ──────
    //
    // Find the first block whose BOTTOM edge exceeds `contentAreaBottom`
    // (= contentAreaTop + 931px). This uses absolute viewport-Y coordinates,
    // so the result is correct regardless of scroll position.
    //
    // We require childCount > 1 before splitting — you cannot split a page
    // with a single block (it would create an empty page).
    if (pageNode.childCount > 1) {
      let splitIdx = -1;
      for (let bi = 0; bi < blockEls.length; bi++) {
        if (blockEls[bi]!.getBoundingClientRect().bottom > contentAreaBottom) {
          splitIdx = bi;
          break;
        }
      }

      if (splitIdx !== -1) {
        // Compute the absolute ProseMirror position of the block at splitIdx.
        let blockAbsPos = pagePos + 1; // skip page open token
        for (let bi = 0; bi < splitIdx; bi++) {
          blockAbsPos += pageNode.child(bi).nodeSize;
        }
        const blockToMove = pageNode.child(splitIdx);

        // Was the cursor inside the block we're about to move?
        // If yes, we must explicitly update the selection after the split —
        // ProseMirror's automatic mapping moves the cursor to the start of the
        // deleted range (page 1), not to the new location of the block (page 2).
        const cursorFrom = state.selection.from;
        const cursorInMovedBlock =
          cursorFrom > blockAbsPos &&
          cursorFrom < blockAbsPos + blockToMove.nodeSize;

        const nextEntry = pageEntries[i + 1];
        let tr = state.tr;

        if (nextEntry) {
          // Prepend block to the start of the existing next page.
          const nextContentStart = nextEntry.pos + 1;
          tr = tr.insert(nextContentStart, blockToMove.copy(blockToMove.content));
          // Delete the block from this page (map pos through the insert).
          const mappedBlockPos = tr.mapping.map(blockAbsPos);
          tr = tr.delete(mappedBlockPos, mappedBlockPos + blockToMove.nodeSize);
        } else {
          // No next page — create one that contains this block.
          const newPage = pageType.create({}, blockToMove.copy(blockToMove.content));
          const currentPageEnd = pagePos + pageNode.nodeSize;
          tr = tr.insert(currentPageEnd, newPage);
          const mappedBlockPos = tr.mapping.map(blockAbsPos);
          tr = tr.delete(mappedBlockPos, mappedBlockPos + blockToMove.nodeSize);
        }

        // Move cursor to the target page when the block the user was typing in
        // got split away. Without this, ProseMirror leaves the cursor at the
        // delete site (end of page 1) — the user then types on page 1 again,
        // the block overflows again, and the cycle repeats indefinitely.
        if (cursorInMovedBlock) {
          let targetPagePos: number;
          if (nextEntry) {
            // Map the existing next page's start position through the full transaction.
            // The delete (before nextEntry.pos) shifts it back by blockToMove.nodeSize.
            targetPagePos = tr.mapping.map(nextEntry.pos);
          } else {
            // The new page is now the last child of the final doc.
            const finalDoc = tr.doc;
            targetPagePos = finalDoc.content.size - finalDoc.lastChild!.nodeSize;
          }
          try {
            // targetPagePos + 1 = first position inside the page (after page open token).
            // TextSelection.near pushes forward to the first valid text cursor position,
            // which lands at the start of the moved block's content.
            tr = tr.setSelection(
              TextSelection.near(tr.doc.resolve(targetPagePos + 1))
            );
          } catch {
            // Position resolve failed — leave cursor where ProseMirror auto-mapped it.
          }
        }

        tr.setMeta("addToHistory", false);
        dispatch(tr);
        return; // one change per rAF — next cycle handles any remaining imbalance
      }
    }

    // ── B) Underflow: pull first block from next page ─────────────────────
    //
    // Pull the next page's first block onto this page if it fits. "Fits" means
    // the block's BOTTOM would still be within `contentAreaBottom` after being
    // pulled. We use the next block's getBoundingClientRect().height (its box
    // height without margin) and add BLOCK_MARGIN (12px for p margin-bottom)
    // plus a 20px oscillation-prevention buffer.
    if (!isLastPage) {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const nextEntry = pageEntries[i + 1]!;
      const nextPageNode = nextEntry.node;

      if (nextPageNode.childCount === 0) continue;

      const nextFirstBlockEl = nextEntry.blockEls[0];
      if (!nextFirstBlockEl) continue;

      const nextFirstBlockHeight = nextFirstBlockEl.getBoundingClientRect().height;
      if (nextFirstBlockHeight === 0) continue; // next page not yet laid out

      // Measure how much vertical space is currently used on this page.
      // usedHeight = bottom of last block − top of text area (viewport-Y).
      const lastBlockEl = blockEls[blockEls.length - 1]!;
      const usedHeight = lastBlockEl.getBoundingClientRect().bottom - contentAreaTop;

      // 12px = p margin-bottom (inter-block spacing after pulling the block in).
      // 20px = oscillation buffer (prevents a fractional overflow from immediately
      //        triggering an overflow-push back, causing an infinite loop).
      const BLOCK_MARGIN = 12;
      const OSCILLATION_BUFFER = 20;
      if (usedHeight + nextFirstBlockHeight + BLOCK_MARGIN + OSCILLATION_BUFFER <= PAGE_CONTENT_HEIGHT) {
        const firstBlockOfNext = nextPageNode.child(0);
        const nextFirstBlockAbsPos = nextEntry.pos + 1;
        const appendAtPos = pagePos + pageNode.nodeSize - 1; // before page close token

        let tr = state.tr;
        // Append the block to the end of this page.
        tr = tr.insert(appendAtPos, firstBlockOfNext.copy(firstBlockOfNext.content));
        // Remove it from the next page (map through the insert).
        const mappedNextPos = tr.mapping.map(nextFirstBlockAbsPos);
        tr = tr.delete(mappedNextPos, mappedNextPos + firstBlockOfNext.nodeSize);

        // If the next page is now empty, delete the page node entirely.
        const nextPageNewPos = tr.mapping.map(nextEntry.pos);
        const nextPageInResult = tr.doc.nodeAt(nextPageNewPos);
        if (
          nextPageInResult &&
          nextPageInResult.type.name === "page" &&
          nextPageInResult.childCount === 0
        ) {
          tr = tr.delete(nextPageNewPos, nextPageNewPos + nextPageInResult.nodeSize);
        }

        tr.setMeta("addToHistory", false);
        dispatch(tr);
        return; // one change per rAF
      }
    }
  }
}

// ─── Pagination ProseMirror plugin ────────────────────────────────────────────

/**
 * Creates the ProseMirror plugin that drives automatic repagination.
 *
 * Schedules a requestAnimationFrame on every editor update, coalescing rapid
 * keystrokes into a single measurement pass. The rAF fires after the browser
 * has laid out the new content, so getBoundingClientRect() and scrollHeight
 * return real values.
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

  // group: "block" makes `page` a valid child of any `block+` content spec,
  // which includes both the default StarterKit doc and our PagedDocument.
  // Without this, ProseMirror silently rejects every page insertion because
  // the schema cannot match the node to a known group.
  group: "block",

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
