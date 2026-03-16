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

/**
 * Minimum height (in px) for a paragraph to be eligible for splitting.
 * Below this threshold, splitting would produce fragments too small to be
 * useful and risks infinite split/merge loops.
 */
const MIN_SPLIT_HEIGHT = 60;

/**
 * Maximum consecutive split/merge dispatches per repaginate scheduling cycle.
 * Prevents infinite loops if a split produces fragments that keep re-triggering.
 */
const MAX_SPLIT_CYCLES = 20;

/** Tracks how many consecutive split/merge dispatches have fired. */
let splitCycleCount = 0;

// ─── Pagination plugin key ────────────────────────────────────────────────────

const paginationKey = new PluginKey("pagePagination");

// ─── findSplitPos ─────────────────────────────────────────────────────────
//
// Given a paragraph DOM element and a maximum height budget, find the
// ProseMirror document position where the paragraph should be split so that
// the first half fits within maxHeight pixels.
//
// Strategy:
//   1. Walk all text nodes in the paragraph's DOM subtree.
//   2. Use Range.getBoundingClientRect() to measure where each character falls.
//   3. Binary search within the text node that straddles the cutoff line.
//   4. Snap back to a word boundary (previous space character) so we don't
//      split mid-word.
//
// Returns null if no valid split position is found (e.g., empty paragraph,
// or the first line alone exceeds maxHeight — nothing we can do).

function findSplitPos(
  view: EditorView,
  blockEl: HTMLElement,
  maxHeight: number
): number | null {
  const paragraphTop = blockEl.getBoundingClientRect().top;
  const cutoffY = paragraphTop + maxHeight;

  const walker = document.createTreeWalker(blockEl, NodeFilter.SHOW_TEXT);
  let lastFittingPos: number | null = null;

  while (walker.nextNode()) {
    const textNode = walker.currentNode as Text;
    const text = textNode.textContent || "";
    if (text.length === 0) continue;

    const range = document.createRange();

    // Quick check: does the entire text node fit below the cutoff?
    range.setStart(textNode, 0);
    range.setEnd(textNode, text.length);
    const fullRect = range.getBoundingClientRect();

    if (fullRect.bottom <= cutoffY) {
      // Entire text node fits — record position after it.
      try {
        const pmPos = view.posAtDOM(textNode, text.length);
        if (pmPos > 0) lastFittingPos = pmPos;
      } catch {
        // posAtDOM failed — skip this text node.
      }
      continue;
    }

    if (fullRect.top >= cutoffY) {
      // Entire text node is below cutoff — don't search further.
      break;
    }

    // This text node straddles the cutoff. Binary search for the exact
    // character position where the line breaks past maxHeight.
    let lo = 0;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      range.setStart(textNode, 0);
      range.setEnd(textNode, mid + 1);
      const midRect = range.getBoundingClientRect();

      if (midRect.bottom <= cutoffY) {
        lo = mid + 1;
        try {
          const pmPos = view.posAtDOM(textNode, mid + 1);
          if (pmPos > 0) lastFittingPos = pmPos;
        } catch {
          // posAtDOM failed — skip this text node.
        }
      } else {
        hi = mid;
      }
    }
    break; // Found the boundary text node — stop walking.
  }

  if (lastFittingPos === null) return null;

  // ── Snap to a word boundary ──────────────────────────────────────────────
  // Walk backward from the split position to find a space character, so we
  // don't break a word in half.
  //
  // We use $pos.textOffset to check if we're inside a text node, then read
  // the character at that offset directly from the node's text. This is
  // position-safe — it correctly handles inline atoms (Tab nodes etc.) that
  // occupy ProseMirror positions but have no text content.
  try {
    const doc = view.state.doc;
    const $start = doc.resolve(lastFittingPos);
    // Don't search past the paragraph start.
    const paragraphStart = lastFittingPos - $start.parentOffset;

    for (let pos = lastFittingPos; pos > Math.max(paragraphStart + 1, lastFittingPos - 100); pos--) {
      const $p = doc.resolve(pos);

      if ($p.textOffset > 0) {
        // We're inside a text node. Get the character at textOffset - 1
        // (the character just before this position within the text node).
        const idx = $p.index($p.depth);
        const textNode = $p.parent.maybeChild(idx);
        if (textNode && textNode.isText && textNode.text) {
          const charBefore = textNode.text[$p.textOffset - 1];
          if (charBefore === " ") return pos;
        }
      }
      // If textOffset === 0, we're at a node boundary (between inline nodes).
      // Not a text position — skip to the next.
    }
  } catch {
    // If resolve fails, use the character-level position.
  }

  return lastFittingPos;
}

// ─── computeDistribution (pure function) ──────────────────────────────────
//
// Given an array of block descriptors (height + optional pageBreak attr),
// compute the ideal page assignment. Returns an array of arrays where each
// inner array holds the indices of blocks assigned to that page.
//
// Exported for unit testing.

export type BlockDescriptor = {
  height: number;
  pageBreak?: string | null;
};

export function computeDistribution(
  blocks: BlockDescriptor[],
  pageContentHeight: number
): number[][] {
  const pages: number[][] = [];
  let currentPage: number[] = [];
  let currentHeight = 0;

  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i]!;
    const { height, pageBreak } = block;

    // Force a new page if the block has `pageBreak: 'before'` and the
    // current page already has content.
    const forceBreak = pageBreak === "before" && currentPage.length > 0;

    const wouldOverflow =
      currentHeight + height > pageContentHeight && currentPage.length > 0;

    if (forceBreak || wouldOverflow) {
      pages.push(currentPage);
      currentPage = [i];
      currentHeight = height;
    } else {
      currentPage.push(i);
      currentHeight += height;
    }
  }

  if (currentPage.length > 0) {
    pages.push(currentPage);
  }

  return pages;
}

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
 *   2. Phase 1: Split oversized paragraphs (taller than a full page).
 *   3. Phase 2: Walk blocks in document order, accumulating height. When the
 *      accumulated height exceeds getPageContentHeight() (931px), start a new
 *      page. Blocks with `pageBreak: 'before'` force a new page.
 *   4. Phase 3: Gap analysis — split paragraphs to fill large gaps at page
 *      boundaries.
 *   5. Phase 0 (merge): Merge adjacent continuation paragraphs ONLY if their
 *      combined height fits within pageContentHeight. This phase runs AFTER
 *      measurement to prevent the split-merge infinite loop: after Phase 1
 *      splits an oversized paragraph, the two halves would exceed
 *      pageContentHeight if merged, so merge is skipped.
 *   6. Compare the computed ideal distribution against the current one using
 *      node identity (same ProseMirrorNode object reference). If identical →
 *      layout is stable, return false. No dispatch.
 *   7. If layout differs → build new page nodes and apply a single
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
 * ── Intra-paragraph splitting ────────────────────────────────────────────────
 * When a paragraph is taller than the full page content height (931px), or
 * when bumping a paragraph to the next page leaves a gap > 200px on the
 * previous page, the engine splits the paragraph at a word boundary using
 * DOM measurement (binary search over text nodes with Range API). The second
 * half is marked with `continuation: true` and rendered without top margin
 * or hanging indent. On subsequent cycles, if the two halves' combined height
 * fits within pageContentHeight, they are merged back (Phase 0, which runs
 * AFTER measurement to avoid infinite split-merge loops).
 *
 * ── Oscillation prevention ───────────────────────────────────────────────────
 * Because we compute the full ideal layout in each rAF and compare with node
 * identity, the function is naturally stable: once it produces layout A,
 * the next rAF re-measures and produces layout A again → isStable = true →
 * no dispatch. Split/merge cycles are capped at MAX_SPLIT_CYCLES (10) to
 * prevent infinite loops.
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
    /** The DOM element for this block (needed for split position finding). */
    el: HTMLElement;
    /** Absolute position of this block node in the document. */
    absPos: number;
  };

  const allBlocks: BlockEntry[] = [];
  let pageElIdx = 0;
  let notYetLaidOut = false;

  doc.forEach((pageNode: ProseMirrorNode, pageOffset: number) => {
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

    pageNode.forEach((blockNode: ProseMirrorNode, blockOffset: number, blockIdx: number) => {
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
      //
      // We only include marginBottom (not marginTop) to avoid over-estimating
      // block heights. Over-estimation creates artificial gaps in the target
      // distribution, which then triggers incorrect gap-filling splits.
      const marginBottom = parseFloat(window.getComputedStyle(el).marginBottom) || 0;
      allBlocks.push({
        node: blockNode,
        height: blockRect.height + marginBottom,
        el,
        absPos: pageOffset + 1 + blockOffset, // +1 for page open token
      });
    });
  });

  if (notYetLaidOut || allBlocks.length === 0) return false;

  const pageContentHeight = getPageContentHeight();

  // ── Phase 1: Check for paragraphs taller than a full page ──────────────
  //
  // If any single paragraph is taller than the page content height, split
  // it immediately. This prevents text from being clipped by overflow:hidden.
  // We split ONE paragraph per rAF cycle for simplicity — the next cycle
  // handles any remaining oversized paragraphs.
  if (splitCycleCount < MAX_SPLIT_CYCLES) {
    for (const block of allBlocks) {
      if (
        block.node.type.name === "paragraph" &&
        block.height > pageContentHeight &&
        block.height >= MIN_SPLIT_HEIGHT &&
        block.node.content.size > 0
      ) {
        // This paragraph is taller than a full page — must be split.
        // The split must produce a first half with at least 100 characters
        // to prevent creating tiny useless fragments.
        const splitPos = findSplitPos(view, block.el, pageContentHeight - 20);
        const minSplitPos = block.absPos + 1 + Math.min(100, Math.floor(block.node.content.size / 2));
        if (splitPos !== null && splitPos >= minSplitPos) {
          splitCycleCount++;
          const tr = state.tr;
          // Split the paragraph at depth 1 (splits the paragraph node,
          // creating two sibling paragraphs).
          tr.split(splitPos, 1);

          // After splitting, the second paragraph starts at
          // splitPos + 1 (the new paragraph open token).
          // Mark it as a continuation with the original paragraph's attrs
          // minus pageBreak (continuation paragraphs should not force breaks).
          const secondParaPos = splitPos + 1;
          try {
            const secondPara = tr.doc.nodeAt(secondParaPos);
            if (secondPara && secondPara.type.name === "paragraph") {
              tr.setNodeMarkup(secondParaPos, null, {
                ...secondPara.attrs,
                continuation: true,
                pageBreak: null,
              });
            }
          } catch {
            // setNodeMarkup can fail at boundary — let the split stand.
          }

          tr.setMeta("addToHistory", false);
          const cursorPos = state.selection.from;
          try {
            const mappedPos = tr.mapping.map(cursorPos);
            tr.setSelection(TextSelection.near(tr.doc.resolve(mappedPos)));
          } catch {
            // Leave cursor at ProseMirror's auto-mapped position.
          }
          dispatch(tr);
          return true;
        }
      }
    }
  }

  // ── Phase 2: Compute ideal page distribution ───────────────────────────
  //
  // Walk blocks in document order, accumulating content height. When adding
  // the next block would overflow getPageContentHeight() (931px), close the
  // current page and start a new one. Blocks with `pageBreak: 'before'`
  // force a new page unconditionally. A page must always have at least one
  // block (avoids creating empty pages).
  //
  // A 20px oscillation buffer is NOT needed here (unlike the old single-move
  // approach). Because we compute the full ideal layout from a DOM snapshot
  // and apply it atomically, there's no block that oscillates between pages
  // across consecutive rAF cycles — the layout stabilises in 1–2 passes.
  const targetPages: ProseMirrorNode[][] = [];
  // Track heights per page for gap analysis in Phase 3.
  const targetPageHeights: number[] = [];
  // Track block indices per page for split targeting.
  const targetPageBlockIndices: number[][] = [];

  let currentPageBlocks: ProseMirrorNode[] = [];
  let currentPageIndices: number[] = [];
  let currentHeight = 0;

  for (let i = 0; i < allBlocks.length; i++) {
    const entry = allBlocks[i]!;
    const { node, height } = entry;

    // Force a page break if this block has `pageBreak: 'before'`.
    const forceBreak =
      node.attrs.pageBreak === "before" && currentPageBlocks.length > 0;

    const wouldOverflow =
      currentHeight + height > pageContentHeight && currentPageBlocks.length > 0;

    if (forceBreak || wouldOverflow) {
      targetPages.push(currentPageBlocks);
      targetPageHeights.push(currentHeight);
      targetPageBlockIndices.push(currentPageIndices);
      currentPageBlocks = [node];
      currentPageIndices = [i];
      currentHeight = height;
    } else {
      currentPageBlocks.push(node);
      currentPageIndices.push(i);
      currentHeight += height;
    }
  }
  if (currentPageBlocks.length > 0) {
    targetPages.push(currentPageBlocks);
    targetPageHeights.push(currentHeight);
    targetPageBlockIndices.push(currentPageIndices);
  }

  // ── Phase 3: Gap analysis — split paragraphs to fill large gaps ────────
  //
  // After computing the distribution, check each page boundary. If the
  // previous page has a large gap (> 200px of unused space) AND the first
  // block on the next page is a long paragraph, split it so part fills the
  // gap. findSplitPos measures from the block's current DOM position —
  // the maxHeight (gap) correctly selects the first N pixels of content
  // regardless of where the block sits in the DOM.
  //
  // Safeguards to prevent creating tiny fragments:
  //   - Gap must be > 200px (no micro-splits)
  //   - Paragraph must have > 200 chars (short paragraphs aren't worth splitting)
  //   - Split position must be > 100 chars into the paragraph
  if (splitCycleCount < MAX_SPLIT_CYCLES) {
    for (let p = 1; p < targetPages.length; p++) {
      const prevPageHeight = targetPageHeights[p - 1]!;
      const gap = pageContentHeight - prevPageHeight;

      if (gap < 200) continue;

      const pageIndices = targetPageBlockIndices[p];
      if (!pageIndices || pageIndices.length === 0) continue;
      const firstBlockIdx = pageIndices[0]!;
      const block = allBlocks[firstBlockIdx]!;

      if (
        block.node.type.name !== "paragraph" ||
        block.node.content.size < 200 ||
        block.height < MIN_SPLIT_HEIGHT
      ) {
        continue;
      }

      // Don't split if the paragraph has a forced page break.
      if (block.node.attrs.pageBreak === "before") continue;

      const splitPos = findSplitPos(view, block.el, gap - 20);
      const minPos = block.absPos + 1 + 100; // At least 100 chars in the first half
      if (splitPos !== null && splitPos >= minPos) {
        splitCycleCount++;
        const tr = state.tr;
        tr.split(splitPos, 1);

        const secondParaPos = splitPos + 1;
        try {
          const secondPara = tr.doc.nodeAt(secondParaPos);
          if (secondPara && secondPara.type.name === "paragraph") {
            tr.setNodeMarkup(secondParaPos, null, {
              ...secondPara.attrs,
              continuation: true,
              pageBreak: null,
            });
          }
        } catch {
          // setNodeMarkup can fail at boundary — let the split stand.
        }

        tr.setMeta("addToHistory", false);
        const cursorPos = state.selection.from;
        try {
          const mappedPos = tr.mapping.map(cursorPos);
          tr.setSelection(TextSelection.near(tr.doc.resolve(mappedPos)));
        } catch {
          // Leave cursor at ProseMirror's auto-mapped position.
        }
        dispatch(tr);
        return true;
      }
    }
  }

  // ── Phase 0 (AFTER measurement): Merge adjacent continuation paragraphs ──
  //
  // Moved here (after measurement + distribution + gap analysis) to prevent
  // the split-merge infinite loop. The old order ran merge BEFORE measurement,
  // so Phase 1 would split an oversized paragraph, then Phase 0 on the next
  // cycle would merge it back (since both halves were still on the same page
  // before distribution ran), causing an infinite loop.
  //
  // Now merge only happens if the combined height of the predecessor +
  // continuation paragraph fits within a single page. After Phase 1 splits
  // an oversized paragraph, the two halves would exceed pageContentHeight
  // if merged, so merge is skipped. Distribution then moves the continuation
  // to the next page, and the layout stabilises.
  {
    let mergePos: number | null = null;

    for (let i = 1; i < allBlocks.length; i++) {
      const prev = allBlocks[i - 1]!;
      const curr = allBlocks[i]!;

      if (
        curr.node.attrs.continuation === true &&
        curr.node.type.name === "paragraph" &&
        prev.node.type.name === "paragraph" &&
        // Critical: don't merge if the result would be oversized.
        // This is the key guard that prevents the split-merge infinite loop.
        prev.height + curr.height <= pageContentHeight
      ) {
        mergePos = curr.absPos;
        break;
      }
    }

    if (mergePos !== null && splitCycleCount < MAX_SPLIT_CYCLES) {
      splitCycleCount++;
      const tr = state.tr;
      // `join` merges the node after `mergePos` into the node before it.
      // The resulting paragraph keeps the first paragraph's attrs (which
      // has continuation: false and the original formatting).
      try {
        tr.join(mergePos);
        tr.setMeta("addToHistory", false);
        const cursorPos = state.selection.from;
        try {
          const mappedPos = tr.mapping.map(cursorPos);
          tr.setSelection(TextSelection.near(tr.doc.resolve(mappedPos)));
        } catch {
          // Leave cursor at ProseMirror's auto-mapped position.
        }
        dispatch(tr);
        return true;
      } catch {
        // Join failed (e.g., incompatible content) — continue with normal pagination.
      }
    }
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

  if (isStable) {
    // Layout is stable — reset the split cycle counter.
    splitCycleCount = 0;
    return false;
  }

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
