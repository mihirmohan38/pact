# Table Support — Implementation Plan

## Overview

Add full table support across the stack: DOCX import, editor rendering & authoring,
suggesting mode (text edits in cells), annotation positioning, DOCX export round-trip,
and comprehensive tests.

**Scope decisions:**
- All OOXML table properties extracted: column widths, colspan, rowspan, cell shading, cell borders, header rows
- Structural changes (add/delete row/col) are **not** tracked as redlines — they apply immediately. Text edits inside cells _are_ tracked.
- Table pagination is **deferred** — tables render inline and may visually overflow a page boundary.

---

## Phase 1: Foundation (Editor Schema + Dependencies)

> Goal: Tables can exist in the ProseMirror schema and render in the editor.

### 1.1 Install Tiptap table extensions

```bash
pnpm add @tiptap/extension-table @tiptap/extension-table-row @tiptap/extension-table-cell @tiptap/extension-table-header --filter @pact/web
```

Four packages. All MIT-licensed, part of the official Tiptap ecosystem.

### 1.2 Register extensions in the editor

**File:** `apps/web/components/editor/ContractEditor.tsx` (line ~527)

Add after the existing Phase 1 extensions block:

```typescript
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";

// In the extensions array:
Table.configure({
  resizable: true,       // Drag column borders to resize
  allowTableNodeSelection: true, // Click edge to select entire table
}),
TableRow,
TableCell,
TableHeader,
```

### 1.3 Register extensions in the export route

**File:** `apps/web/app/api/contracts/[contractId]/export/route.ts` (line 60)

The `generateHTML()` call currently only passes `[StarterKit, Page]`. Add:

```typescript
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";

const rawHtml = generateHTML(pmJSON, [
  StarterKit, Page, Table, TableRow, TableCell, TableHeader,
]);
```

### 1.4 Base table CSS

**File:** `apps/web/app/globals.css`

Add table styles following DESIGN.md tokens (warm neutrals, Inter font for chrome):

```css
/* ── Tables ───────────────────────────────────────────────────────────── */
.ProseMirror table {
  border-collapse: collapse;
  width: 100%;
  margin: 8px 0;
  table-layout: fixed;
}

.ProseMirror th,
.ProseMirror td {
  border: 1px solid oklch(0.75 0.01 85);    /* warm neutral border */
  padding: 6px 10px;
  vertical-align: top;
  min-width: 48px;
  position: relative;
}

.ProseMirror th {
  background: oklch(0.94 0.006 85);         /* subtle warm header bg */
  font-weight: 600;
}

/* Selected cell highlight (Tiptap adds this class) */
.ProseMirror .selectedCell {
  background: oklch(0.92 0.04 145 / 0.3);  /* forest green tint */
}

/* Column resize handle */
.ProseMirror .column-resize-handle {
  position: absolute;
  right: -2px;
  top: 0;
  bottom: 0;
  width: 4px;
  background: oklch(0.32 0.10 145);         /* --primary */
  cursor: col-resize;
  z-index: 10;
}

/* Resize cursor on the whole table when dragging */
.ProseMirror.resize-cursor {
  cursor: col-resize;
}
```

### 1.5 Verification checkpoint

After Phase 1, manually test:
- [ ] Paste an HTML table into the editor → renders with borders
- [ ] Type inside table cells
- [ ] Tab between cells
- [ ] Column resize handles appear and work

---

## Phase 2: DOCX Import

> Goal: Imported .docx files preserve table structure with all formatting.

### 2.1 Activate `buildTableNode()` — replace the flattening block

**File:** `apps/web/lib/docx-importer.ts` (lines 1131–1171)

The current two-pass architecture:
1. **Pass 1** extracts `ParagraphFormat[]` from top-level elements
2. **Pass 2** builds Tiptap nodes from those formats

Tables break this model because they're not paragraphs — they're block-level containers.
The fix is to change the architecture to produce `JSONContent[]` (mixed paragraphs + tables)
directly in Pass 1, eliminating the intermediate `ParagraphFormat[]` for table content.

**Concrete change:**

Replace the current `buildTiptapContent()` two-pass loop (lines 1131–1171) with a
single-pass approach that:

1. For `<w:p>`: extract format → build paragraph node (same as today)
2. For `<w:tbl>`: call `buildTableNode()` → get a table `JSONContent` directly

This means `buildTiptapContent()` returns `JSONContent[]` blocks directly instead of
going through the `ParagraphFormat[]` intermediate. The `normalizeIndents()` call
should still run on non-table paragraphs (extract them from the block list).

```typescript
// Pseudocode for the new buildTiptapContent loop:
const blocks: JSONContent[] = [];
while ((match = topLevelRegex.exec(bodyXml)) !== null) {
  const xml = match[0];
  if (xml.startsWith("<w:tbl")) {
    blocks.push(buildTableNode(xml, docDefaults, numbering, relsMap, styleProps, state));
  } else {
    const fmt = extractParagraphFormat(xml, relsMap, styleProps);
    normalizeAndBuild(fmt, ...); // existing logic
    blocks.push(buildParagraphNode(fmt, docDefaults, numbering, state));
  }
}
```

**Risk:** `normalizeIndents()` currently runs on all formats before building nodes.
With tables, we need to either:
- (a) Extract formats from table cells, include them in `normalizeIndents()`, then build — adds complexity
- (b) Skip indent normalization for table cell content — acceptable because table cells rarely have numbered lists

**Recommendation:** Option (b) for v1. Table cell content uses raw indents.

### 2.2 Add rowspan support to `buildTableNode()`

**File:** `apps/web/lib/docx-importer.ts` (function at line 1332)

OOXML rowspan uses a two-marker system:
- `<w:vMerge w:val="restart"/>` → start of a vertically merged cell
- `<w:vMerge/>` (no val) → continuation cell (should be skipped, rowspan incremented)

Implementation:
1. First pass: scan all rows to compute the column grid (which columns have vMerge)
2. Second pass: build nodes, tracking active rowspans per column
3. On `restart`: set `attrs.rowspan` on the cell node, mark column as "merging"
4. On continuation: skip the cell entirely (don't emit a `tableCell` node)
5. On normal cell: reset column merge state

```typescript
// In buildTableNode, after extracting tcPrXml:
const vMergeMatch = tcPrXml.match(/<w:vMerge(?:\s+w:val="([^"]*)")?/);
if (vMergeMatch) {
  if (vMergeMatch[1] === "restart") {
    // Start of vertical merge — cell emitted with rowspan (computed after scan)
    cellNode.attrs = { ...cellNode.attrs, rowspan: computedSpan };
  } else {
    // Continuation — skip this cell
    continue;
  }
}
```

**Note:** Computing the rowspan requires knowing how many continuation cells follow.
Best approach: pre-scan all rows to build a merge map, then use it during node construction.

### 2.3 Add column width extraction

**File:** `apps/web/lib/docx-importer.ts` (in `buildTableNode`)

Extract `<w:tblGrid>` to get column widths:

```typescript
const gridMatch = tblXml.match(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/);
if (gridMatch) {
  const colWidths: number[] = [];
  const colRegex = /<w:gridCol\s+w:w="(\d+)"/g;
  let colMatch;
  while ((colMatch = colRegex.exec(gridMatch[1]!)) !== null) {
    colWidths.push(parseInt(colMatch[1]!, 10)); // twips
  }
  // Convert twips to pixels (1 twip = 1/1440 inch, 96 DPI → 1 twip ≈ 0.0667px)
  // Tiptap Table expects colwidth in pixels
  const colWidthsPx = colWidths.map(tw => Math.round(tw / 15));
}
```

Set on each cell: `attrs.colwidth = [widthPx]` (array because merged cells can span multiple).

### 2.4 Add cell shading extraction

**File:** `apps/web/lib/docx-importer.ts` (in `buildTableNode`, per-cell)

```typescript
const shdMatch = tcPrXml.match(/<w:shd[^>]+w:fill="([0-9A-Fa-f]{6})"/);
if (shdMatch && shdMatch[1] !== "auto") {
  cellNode.attrs = { ...cellNode.attrs, background: `#${shdMatch[1]}` };
}
```

Tiptap's TableCell extension accepts a `background` attribute natively.

### 2.5 Add cell border extraction

**File:** `apps/web/lib/docx-importer.ts` (in `buildTableNode`, per-cell)

OOXML borders are in `<w:tcBorders>` with child elements for each side:
`<w:top>`, `<w:bottom>`, `<w:left>`, `<w:right>`, `<w:insideH>`, `<w:insideV>`

Each has attributes: `w:val` (style), `w:sz` (size in 1/8pt), `w:color` (hex).

**Approach:** Store as a serialized JSON attr on the cell node. The Tiptap TableCell
extension can be extended to render these as inline styles.

```typescript
// Extract border info
const bordersMatch = tcPrXml.match(/<w:tcBorders>([\s\S]*?)<\/w:tcBorders>/);
if (bordersMatch) {
  const borderSides = ["top", "bottom", "left", "right"];
  const borders: Record<string, { style: string; width: number; color: string }> = {};
  for (const side of borderSides) {
    const sideMatch = bordersMatch[1]!.match(
      new RegExp(`<w:${side}[^>]+w:val="([^"]+)"[^>]+w:sz="(\\d+)"[^>]+w:color="([^"]+)"`)
    );
    if (sideMatch) {
      borders[side] = {
        style: sideMatch[1]!,
        width: parseInt(sideMatch[2]!, 10) / 8, // convert 1/8pt to pt
        color: `#${sideMatch[3]}`,
      };
    }
  }
  if (Object.keys(borders).length > 0) {
    cellNode.attrs = { ...cellNode.attrs, borderData: JSON.stringify(borders) };
  }
}
```

**Requires:** Custom extension of Tiptap's TableCell to add the `borderData` attribute
and render it as inline CSS. See Phase 3.3.

### 2.6 Add header row detection

**File:** `apps/web/lib/docx-importer.ts` (in `buildTableNode`, per-row)

```typescript
const trPrMatch = trXml.match(/<w:trPr>([\s\S]*?)<\/w:trPr>/);
const isHeader = trPrMatch && /<w:tblHeader/.test(trPrMatch[1] ?? "");
```

If `isHeader`, emit cells as `type: "tableHeader"` instead of `type: "tableCell"`.

### 2.7 Pass `styleProps` to `buildTableNode()`

The existing dead `buildTableNode()` doesn't accept `styleProps` — add it as a parameter
so `extractParagraphFormat()` inside table cells can resolve style-based formatting
(bold/italic from named styles like "Heading1").

### 2.8 Paragraph index alignment — no change needed

Both `parseCommentRanges()` and `parseTrackedChanges()` use `<w:p>` regex on the body XML,
which matches paragraphs inside table cells in document order. `collectBlockNodes()`
recursively traverses the Tiptap JSON tree (including into table → tableRow → tableCell)
in the same DFS order. **Indices naturally align.** No changes needed to comment or
redline injection.

---

## Phase 3: Custom Table Cell Extension + Border Rendering

> Goal: Cell borders from .docx render correctly; schema supports all custom attrs.

### 3.1 Create custom TableCell extension

**File:** `apps/web/components/editor/extensions/TableCell.ts` (new file)

Extend Tiptap's built-in `TableCell` to add custom attributes:

```typescript
import TiptapTableCell from "@tiptap/extension-table-cell";

export const TableCell = TiptapTableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      background: {
        default: null,
        parseHTML: (el) => el.style.backgroundColor || null,
        renderHTML: (attrs) => attrs.background
          ? { style: `background-color: ${attrs.background}` }
          : {},
      },
      borderData: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-border") || null,
        renderHTML: (attrs) => {
          if (!attrs.borderData) return {};
          const borders = JSON.parse(attrs.borderData);
          const style = Object.entries(borders)
            .map(([side, b]) => `border-${side}: ${b.width}pt ${mapBorderStyle(b.style)} ${b.color}`)
            .join("; ");
          return { style, "data-border": attrs.borderData };
        },
      },
    };
  },
});
```

### 3.2 Create custom TableHeader extension (same pattern)

**File:** `apps/web/components/editor/extensions/TableHeader.ts` (new file)

Same `background` + `borderData` attributes as TableCell.

### 3.3 Border style mapping helper

**File:** `apps/web/components/editor/extensions/table-utils.ts` (new file)

```typescript
/** Map OOXML border style names to CSS border-style values. */
export function mapBorderStyle(ooxmlStyle: string): string {
  const map: Record<string, string> = {
    single: "solid",
    double: "double",
    dashed: "dashed",
    dotted: "dotted",
    none: "none",
    nil: "none",
  };
  return map[ooxmlStyle] ?? "solid";
}
```

### 3.4 Use custom extensions instead of stock ones

Update `ContractEditor.tsx` and `export/route.ts` to import from
`@/components/editor/extensions/TableCell` instead of `@tiptap/extension-table-cell`.
Same for `TableHeader`.

---

## Phase 4: Editor Table Authoring UI

> Goal: Users can create and modify tables in the editor.

### 4.1 "Insert Table" in the menu bar

**File:** `apps/web/components/editor/EditorMenuBar.tsx`

Add to the Insert dropdown (after "Page break"):

```
Table → opens a grid picker (rows × cols, max 8×8)
```

Implementation: A small popover with an interactive grid. On click, call:
```typescript
editor.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run();
```

### 4.2 Table context toolbar

**File:** `apps/web/components/editor/TableToolbar.tsx` (new file)

A floating toolbar that appears when the cursor is inside a table. Shows:

| Button | Command | Description |
|--------|---------|-------------|
| Add column before | `addColumnBefore()` | |
| Add column after | `addColumnAfter()` | |
| Add row above | `addRowBefore()` | |
| Add row below | `addRowAfter()` | |
| Delete column | `deleteColumn()` | |
| Delete row | `deleteRow()` | |
| Delete table | `deleteTable()` | |
| Merge cells | `mergeCells()` | Only enabled when multiple cells selected |
| Split cell | `splitCell()` | Only enabled on merged cell |
| Toggle header row | `toggleHeaderRow()` | |

**Positioning:** Render above the table, anchored to the table's top edge.
Use `editor.isActive("table")` to show/hide.

### 4.3 Table toolbar CSS

**File:** `apps/web/app/globals.css`

Style the toolbar to match the existing editor chrome (h-[52px] title bar aesthetic,
Inter font, warm neutrals).

### 4.4 Right-click context menu (optional, lower priority)

Could add table operations to a right-click context menu when inside a table.
Deferred — the toolbar covers all operations.

---

## Phase 5: Suggesting Mode in Table Cells

> Goal: Text edits inside table cells are tracked as redlines. Structural changes are not.

### 5.1 Verify keystroke interception works in cells

**File:** `apps/web/components/editor/ContractEditor.tsx` (lines ~1200-1470)

The current `handleKeyDown` handler uses:
- `editor.state.selection` to get cursor position
- `editor.state.doc.resolve(pos)` to get the resolved position
- `doc.descendants()` to find marked text

All of these work inside table cells because ProseMirror positions are flat (absolute offsets
into the document tree). **No changes expected** for basic character insertion/deletion.

**Test cases to verify:**
- [ ] Type in a cell in suggesting mode → InsertionMark wraps the text
- [ ] Backspace in a cell → DeletionMark wraps the deleted text
- [ ] Delete at end of a cell paragraph → should NOT cross into the next cell (see 5.2)

### 5.2 Boundary enforcement: prevent redlines from crossing cell boundaries

**File:** `apps/web/components/editor/ContractEditor.tsx`

When the user presses Backspace at the start of a cell paragraph, ProseMirror would
normally try to join with the previous cell. In suggesting mode, this must be blocked.

```typescript
// In the Backspace handler, check if we're at the start of a table cell:
const $pos = editor.state.doc.resolve(selection.from);
const cellDepth = findCellDepth($pos); // walk up $pos.depth looking for tableCell/tableHeader
if (cellDepth !== null) {
  const cellStart = $pos.start(cellDepth);
  if (selection.from === cellStart) {
    // At the start of a cell — Backspace should do nothing in suggesting mode
    return true; // consume the event
  }
}
```

Same logic for Delete at the end of a cell.

### 5.3 Tab key handling

Tab inside a table should move to the next cell (Tiptap Table handles this by default).
In suggesting mode, Tab should still navigate cells, NOT insert a tab character as a redline.

Verify this works — if not, add an early return in `handleKeyDown` for Tab when inside a table.

### 5.4 Structural operations bypass redlines

When the user clicks "Add row" or "Delete column" in the table toolbar, these operations
should execute immediately regardless of suggesting mode. The toolbar calls Tiptap commands
directly (not through the keystroke handler), so this should work by default.

**Verify:** Adding a row in suggesting mode doesn't wrap the new row in InsertionMark.

---

## Phase 6: Annotation Positioning in Tables

> Goal: Comment bubbles and inline annotation bubbles render correctly for content in table cells.

### 6.1 InlineAnnotationBubbles — verify positioning

**File:** `apps/web/components/editor/InlineAnnotationBubbles.tsx`

The current positioning logic:
1. `findMarkPosition()` → uses `doc.descendants()` (works in table cells)
2. `editor.view.coordsAtPos()` → returns viewport coordinates for any position
3. `getCanvasRelativePosition()` → converts to canvas-relative offset

This should work inside table cells because `coordsAtPos()` returns the correct viewport
position regardless of document structure.

**Potential issue:** Tables can be wider than the text column, pushing bubbles outside
the annotation gutter. Test with a wide table and verify bubbles don't overlap.

### 6.2 FloatingContextBar — verify positioning

**File:** `apps/web/components/editor/FloatingContextBar.tsx`

Same `coordsAtPos()` approach — should work. Test with selections inside table cells.

### 6.3 AnnotationsPanel — no changes expected

The panel is document-structure-agnostic. It just renders a list sorted by creation time.

### 6.4 Comment creation inside table cells

Test the full flow:
1. Select text inside a table cell
2. FloatingContextBar appears
3. Click "Comment"
4. InlineCommentComposer appears at the correct position
5. Submit comment → CommentMark applied to the cell text
6. Annotation bubble appears in the margin

**Expected:** Works without changes, since CommentMark is a mark on text nodes
(structure-agnostic). Needs integration testing.

---

## Phase 7: DOCX Export Round-Trip

> Goal: Tables survive import → edit → export with formatting preserved.

### 7.1 Verify `generateHTML()` output

After Phase 1.3 (adding table extensions to the export route), `generateHTML()` should
produce `<table>`, `<tr>`, `<td>`, `<th>` elements. Verify the HTML output includes:

- Column widths as inline styles or `<colgroup>/<col>` elements
- Cell background colors as inline styles
- Cell borders as inline styles (from the custom renderHTML in Phase 3.1)
- Colspan/rowspan attributes on `<td>`/`<th>` elements

### 7.2 Verify `html-docx-js-typescript` handles our HTML

The library converts HTML tables to DOCX `<w:tbl>` elements. Test with:
- Simple table (3×3)
- Table with merged cells (colspan + rowspan)
- Table with background colors
- Table with custom borders

**Known limitation:** `html-docx-js-typescript` may not preserve all CSS border styles.
If fidelity is insufficient, consider switching to a more capable library or using
direct OOXML generation for tables (like the importer does in reverse).

### 7.3 `stripPageWrappers()` audit

**File:** `apps/web/lib/docx-utils.ts`

Verify the regex that strips page wrapper divs doesn't accidentally match table elements.
Quick audit — the function should only strip `.editor-page` wrapper divs.

---

## Phase 8: Tests

> Goal: Comprehensive test coverage for all table functionality.

### 8.1 Create test fixtures

**Directory:** `apps/web/tests/fixtures/`

Create `.docx` files (using Word or a script) containing:
- `table-simple.docx` — 3×3 table with text in each cell
- `table-merged.docx` — table with colspan and rowspan
- `table-styled.docx` — table with cell shading, borders, header row
- `table-nested.docx` — table inside a table cell (rare but possible)
- `table-with-comments.docx` — comments anchored to text inside table cells
- `table-with-redlines.docx` — tracked changes inside table cells

### 8.2 Import unit tests

**File:** `apps/web/tests/unit/import.test.ts` (extend)

```
describe("Table import", () => {
  it("preserves table structure (rows, cells, content)")
  it("extracts colspan from gridSpan")
  it("extracts rowspan from vMerge")
  it("extracts column widths from tblGrid")
  it("extracts cell shading")
  it("extracts cell borders")
  it("detects header rows and uses tableHeader node type")
  it("handles empty cells (at least one paragraph)")
  it("handles nested tables")
  it("preserves comments anchored inside table cells")
  it("preserves redlines inside table cells")
  it("paragraph indices align between OOXML and Tiptap JSON")
})
```

### 8.3 Export round-trip tests

**File:** `apps/web/tests/unit/export.test.ts` (new or extend)

```
describe("Table export round-trip", () => {
  it("tables survive import → generateHTML → asBlob")
  it("colspan/rowspan preserved in exported HTML")
  it("cell background colors preserved in exported HTML")
  it("cell borders preserved in exported HTML")
})
```

### 8.4 Editor integration tests

Test suggesting mode interactions manually and/or with Playwright:
- Type in a table cell in suggesting mode → InsertionMark created
- Backspace at cell start → no-op (boundary enforcement)
- Delete at cell end → no-op (boundary enforcement)
- Tab navigates between cells in suggesting mode
- Accept/reject redline inside a table cell
- Add comment to text in a table cell

### 8.5 Existing test regression

Run the full existing test suite to verify that un-flattening tables doesn't break
paragraph index alignment for the `prime-broker.docx` fixture (which has 22 tables).

---

## Implementation Order

```
Phase 1 (Foundation)          ~0.5 days
  └→ Phase 2 (Import)         ~2-3 days    ← hardest phase (rowspan, borders)
       └→ Phase 3 (Custom ext) ~0.5 days
            └→ Phase 4 (UI)    ~1-2 days
Phase 5 (Suggesting mode)     ~1-2 days    ← can start after Phase 1
Phase 6 (Annotations)         ~0.5 days    ← mostly testing, few code changes
Phase 7 (Export)               ~1 day       ← can start after Phase 3
Phase 8 (Tests)                ~2-3 days    ← throughout, but fixture creation + 8.4/8.5 at end
```

**Critical path:** Phase 1 → Phase 2 → Phase 3 → Phase 7 (import-to-export pipeline)

**Parallelizable:** Phase 4 (UI) and Phase 5 (suggesting mode) can be built in parallel
after Phase 1 is complete. Phase 6 (annotations) is mostly testing.

**Total estimate:** ~10-12 working days

---

## Risks & Mitigations

| Risk | Impact | Mitigation |
|------|--------|------------|
| `html-docx-js-typescript` doesn't preserve table formatting on export | Export loses borders/widths | Test early in Phase 7; fallback to direct OOXML generation if needed |
| Rowspan computation in importer is complex (multi-pass scan) | Import bugs for merged cells | Start with colspan-only; add rowspan as a second pass |
| Table pagination overflow | Tables visually break page layout | Deferred by design; add `overflow: hidden` or `page-break-inside: avoid` CSS as stopgap |
| Suggesting mode edge cases at cell boundaries | Corrupted document state | Aggressive boundary checking in Phase 5.2; block operations that would cross cells |
| `prime-broker.docx` regression | Existing imports break | Run existing tests continuously; the 22-table fixture is the canary |

---

## Known Limitations & Backlog

### ⚠️ BACKLOG: Export library uses altChunk, not native OOXML

**Status:** Accepted for v1. Decision date: 2026-03-07.

`html-docx-js-typescript` does NOT generate native OOXML `<w:tbl>` elements. Instead it
embeds raw HTML as an MHT file (`word/afchunk.mht`) inside the .docx ZIP and references
it via `<w:altChunk>`. Word's rendering engine converts the HTML to native elements on
open.

**What works:**
- Microsoft Word — tables render correctly (Word converts HTML → native on open)

**What doesn't:**
- LibreOffice — inconsistent altChunk support; tables may not render
- Google Docs — limited altChunk support; tables may appear as plain text
- Programmatic .docx inspection — no native `<w:tbl>` elements in `word/document.xml`

**Future fix options (pick one when cross-app compat is needed):**
1. Switch to `docx` npm package — generates native OOXML; requires rewriting export
   pipeline from HTML-based to programmatic Tiptap JSON → docx API calls (~2-3 days)
2. Build custom HTML-to-OOXML table converter — post-process the .docx ZIP to replace
   altChunk tables with native `<w:tbl>` elements (~1-2 days, fragile)
3. Switch to a different export library that generates native OOXML

**De-risk test:** `apps/web/tests/unit/export-table-derisk.test.ts` — confirms altChunk
behavior with 17 test cases covering all table features.

---

## Files Changed (Summary)

| File | Change |
|------|--------|
| `apps/web/package.json` | Add 4 Tiptap table packages |
| `apps/web/components/editor/ContractEditor.tsx` | Register table extensions; boundary enforcement in suggesting mode |
| `apps/web/lib/docx-importer.ts` | Activate `buildTableNode()`, add rowspan/widths/shading/borders/headers |
| `apps/web/app/api/contracts/[contractId]/export/route.ts` | Add table extensions to `generateHTML()` |
| `apps/web/app/globals.css` | Table CSS (borders, selection, resize handles) |
| `apps/web/components/editor/extensions/TableCell.ts` | **New** — custom extension with `background` + `borderData` attrs |
| `apps/web/components/editor/extensions/TableHeader.ts` | **New** — same custom attrs as TableCell |
| `apps/web/components/editor/extensions/table-utils.ts` | **New** — `mapBorderStyle()` helper |
| `apps/web/components/editor/EditorMenuBar.tsx` | "Insert Table" with grid picker |
| `apps/web/components/editor/TableToolbar.tsx` | **New** — floating toolbar for table operations |
| `apps/web/tests/unit/import.test.ts` | Table import tests |
| `apps/web/tests/unit/export.test.ts` | **New** — export round-trip tests |
| `apps/web/tests/fixtures/table-*.docx` | **New** — 6 test fixtures |
