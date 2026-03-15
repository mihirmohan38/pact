"use client";

/**
 * EditorMenuBar — the Google Docs-style "File Edit View Insert Format" menu row.
 *
 * Each menu trigger opens a shadcn DropdownMenu. Actions are split by concern:
 *
 *   File   — document-level operations (new, open, copy, share, download, delete…)
 *   Edit   — text editing operations (undo, redo, cut/copy/paste hints, select all, find)
 *   View   — visual chrome toggles (ruler, comments, editing mode)
 *   Insert — content insertion (links; image is backlog)
 *   Format — text formatting (bold, italic, underline…, colour, highlight, clear)
 *
 * Greyed-out items have pointer-events-none and opacity-50 — they're visible but
 * non-interactive. A BACKLOG comment at the bottom lists all greyed items.
 *
 * Props forwarded from ContractEditor carry all the state needed to avoid
 * circular dependencies between the menu and the editor.
 */

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import type { Editor } from "@tiptap/react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// ── Swatch presets (shared with EditorToolbar) ───────────────────────────────

/** 10 text-colour presets — hex values used by @tiptap/extension-color */
export const TEXT_COLORS: { label: string; value: string }[] = [
  { label: "Black", value: "#000000" },
  { label: "Dark grey", value: "#4a4a4a" },
  { label: "Grey", value: "#9e9e9e" },
  { label: "Red", value: "#e53935" },
  { label: "Orange", value: "#fb8c00" },
  { label: "Yellow", value: "#f9a825" },
  { label: "Green", value: "#2e7d32" },
  { label: "Teal", value: "#00695c" },
  { label: "Blue", value: "#1565c0" },
  { label: "Purple", value: "#6a1b9a" },
];

/** 6 highlight presets — hex values used by @tiptap/extension-highlight */
export const HIGHLIGHT_COLORS: { label: string; value: string }[] = [
  { label: "Yellow", value: "#fff9c4" },
  { label: "Green", value: "#c8e6c9" },
  { label: "Blue", value: "#bbdefb" },
  { label: "Pink", value: "#f8bbd9" },
  { label: "Orange", value: "#ffe0b2" },
  { label: "Purple", value: "#e1bee7" },
];

// ── Props ────────────────────────────────────────────────────────────────────

export interface EditorMenuBarProps {
  editor: Editor | null;
  contractId: string;
  contractTitle: string;
  orgId: string;
  showRuler: boolean;
  showComments: boolean;
  onToggleRuler: () => void;
  onToggleComments: () => void;
  onToggleFindReplace: () => void;
  onExport: () => void;
}

// ── MenuTrigger — shared button style for all menu labels ────────────────────

function MenuTrigger({
  label,
  children,
}: {
  label: string;
  children?: React.ReactNode;
}) {
  return (
    <DropdownMenuTrigger asChild>
      <button
        className={[
          "rounded px-2.5 py-1 font-sans text-[13px] text-[var(--text-secondary)]",
          "hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)] transition-colors duration-100",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        ].join(" ")}
        aria-label={`${label} menu`}
      >
        {children ?? label}
      </button>
    </DropdownMenuTrigger>
  );
}

// ── BacklogItem — greyed-out placeholder for future features ─────────────────

function BacklogItem({ children }: { children: React.ReactNode }) {
  return (
    <DropdownMenuItem className="pointer-events-none opacity-50 cursor-not-allowed">
      {children}
    </DropdownMenuItem>
  );
}

// ── FileMenu ─────────────────────────────────────────────────────────────────

function FileMenu({
  contractId,
  contractTitle,
  orgId,
  onExport,
}: Pick<
  EditorMenuBarProps,
  "contractId" | "contractTitle" | "orgId" | "onExport"
>) {
  const router = useRouter();

  const handleMakeCopy = async () => {
    try {
      const res = await fetch("/api/contracts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: `Copy of ${contractTitle}`,
          orgId,
        }),
      });
      if (!res.ok) return;
      const { id } = await res.json();
      router.push(`/contracts/${id}`);
    } catch {
      // Silently fail — user still has the original contract open.
    }
  };

  const handleShare = async () => {
    const url = window.location.href;
    try {
      await navigator.clipboard.writeText(url);
      // Brief visual feedback via window.alert; Phase 2 will use a toast.
      // Note: this is intentionally lightweight — see backlog.
      alert("Link copied");
    } catch {
      // Clipboard API blocked — fall back to prompt.
      window.prompt("Copy this link:", url);
    }
  };

  const handleEmail = () => {
    const subject = encodeURIComponent(contractTitle);
    const body = encodeURIComponent(window.location.href);
    window.open(`mailto:?subject=${subject}&body=${body}`);
  };

  const handleMoveToTrash = async () => {
    if (
      !window.confirm(
        `Move "${contractTitle}" to trash? This cannot be undone.`
      )
    )
      return;
    try {
      const res = await fetch(`/api/contracts/${contractId}`, {
        method: "DELETE",
      });
      if (!res.ok) return;
      router.push("/dashboard");
    } catch {
      // Silently fail — contract still exists.
    }
  };

  const handleRename = () => {
    // Delegate to the InlineTitleEditor in the header.
    const el = document.getElementById("inline-title-editor");
    if (el instanceof HTMLElement) el.click();
  };

  return (
    <DropdownMenu>
      <MenuTrigger label="File" />
      <DropdownMenuContent align="start" className="w-52 p-1.5">
        <DropdownMenuItem onClick={() => router.push("/dashboard")}>
          New
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => router.push("/dashboard")}>
          Open
        </DropdownMenuItem>
        <DropdownMenuItem onClick={handleMakeCopy}>
          Make a copy
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={handleShare}>Share</DropdownMenuItem>
        <DropdownMenuItem onClick={handleEmail}>Email</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onExport}>Download</DropdownMenuItem>
        <DropdownMenuItem onClick={handleRename}>Rename</DropdownMenuItem>
        <DropdownMenuItem variant="destructive" onClick={handleMoveToTrash}>
          Move to trash
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <BacklogItem>Version history</BacklogItem>
        <BacklogItem>Page setup</BacklogItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => window.print()}>Print</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── EditMenu ──────────────────────────────────────────────────────────────────

function EditMenu({
  editor,
  onToggleFindReplace,
}: Pick<EditorMenuBarProps, "editor" | "onToggleFindReplace">) {
  return (
    <DropdownMenu>
      <MenuTrigger label="Edit" />
      <DropdownMenuContent align="start" className="w-52 p-1.5">
        <DropdownMenuItem
          onClick={() => editor?.chain().focus().undo().run()}
          disabled={!editor?.can().undo()}
        >
          Undo
          <DropdownMenuShortcut>⌘Z</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => editor?.chain().focus().redo().run()}
          disabled={!editor?.can().redo()}
        >
          Redo
          <DropdownMenuShortcut>⌘⇧Z</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Cut/Copy/Paste/Delete are browser-native — display hints only */}
        <DropdownMenuItem className="pointer-events-none">
          Cut
          <DropdownMenuShortcut>⌘X</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem className="pointer-events-none">
          Copy
          <DropdownMenuShortcut>⌘C</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem className="pointer-events-none">
          Paste
          <DropdownMenuShortcut>⌘V</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => editor?.chain().focus().selectAll().run()}
        >
          Select all
          <DropdownMenuShortcut>⌘A</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onToggleFindReplace}>
          Find &amp; replace
          <DropdownMenuShortcut>⌘⇧H</DropdownMenuShortcut>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── ViewMenu ──────────────────────────────────────────────────────────────────

function ViewMenu({
  showRuler,
  showComments,
  onToggleRuler,
  onToggleComments,
}: Pick<
  EditorMenuBarProps,
  "showRuler" | "showComments" | "onToggleRuler" | "onToggleComments"
>) {
  return (
    <DropdownMenu>
      <MenuTrigger label="View" />
      <DropdownMenuContent align="start" className="w-52 p-1.5">
        {/* Mode submenu — Suggesting / Viewing are backlog */}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Mode</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="p-1.5">
            <DropdownMenuCheckboxItem
              {...{ checked: true }}
              className="pointer-events-none"
            >
              Editing
            </DropdownMenuCheckboxItem>
            <BacklogItem>Suggesting</BacklogItem>
            <BacklogItem>Viewing</BacklogItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          {...(showRuler !== undefined ? { checked: showRuler } : {})}
          onCheckedChange={onToggleRuler}
        >
          Show ruler
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem
          {...(showComments !== undefined ? { checked: showComments } : {})}
          onCheckedChange={onToggleComments}
        >
          Show comments
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── TableGridPicker — interactive 8×8 grid for choosing table dimensions ─────

function TableGridPicker({ editor }: { editor: Editor | null }) {
  const [hoverRow, setHoverRow] = useState(0);
  const [hoverCol, setHoverCol] = useState(0);

  const handleInsert = useCallback(
    (rows: number, cols: number) => {
      editor
        ?.chain()
        .focus()
        .insertTable({ rows, cols, withHeaderRow: true })
        .run();
    },
    [editor],
  );

  return (
    <div className="px-2 py-1.5">
      <div className="grid gap-[3px]" style={{ gridTemplateColumns: "repeat(8, 18px)" }}>
        {Array.from({ length: 64 }, (_, i) => {
          const row = Math.floor(i / 8) + 1;
          const col = (i % 8) + 1;
          const isHighlighted = row <= hoverRow && col <= hoverCol;
          return (
            <button
              key={i}
              type="button"
              className={`h-[18px] w-[18px] rounded-[3px] border transition-colors ${
                isHighlighted
                  ? "border-primary/40 bg-[var(--color-sage-light)]"
                  : "border-[var(--border-default)] bg-white"
              }`}
              onMouseEnter={() => { setHoverRow(row); setHoverCol(col); }}
              onClick={() => handleInsert(row, col)}
            />
          );
        })}
      </div>
      <p className="mt-1.5 text-center text-xs text-muted-foreground">
        {hoverRow > 0 && hoverCol > 0 ? `${hoverCol} × ${hoverRow}` : "Select size"}
      </p>
    </div>
  );
}

// ── InsertMenu ────────────────────────────────────────────────────────────────

function InsertMenu({ editor }: Pick<EditorMenuBarProps, "editor">) {
  const handleInsertLink = () => {
    const url = window.prompt("Enter URL:");
    if (!url) return;
    const href = url.startsWith("http") ? url : `https://${url}`;
    editor
      ?.chain()
      .focus()
      .extendMarkRange("link")
      .setLink({ href })
      .run();
  };

  return (
    <DropdownMenu>
      <MenuTrigger label="Insert" />
      <DropdownMenuContent align="start" className="w-52 p-1.5">
        <DropdownMenuItem onClick={handleInsertLink}>
          Link
          <DropdownMenuShortcut>⌘K</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Table</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="p-0">
            <TableGridPicker editor={editor} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() => editor?.chain().focus().splitPage().run()}
        >
          Page break
          <DropdownMenuShortcut>⌘↵</DropdownMenuShortcut>
        </DropdownMenuItem>
        <BacklogItem>Image</BacklogItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── FormatMenu ────────────────────────────────────────────────────────────────

function FormatMenu({ editor }: Pick<EditorMenuBarProps, "editor">) {
  return (
    <DropdownMenu>
      <MenuTrigger label="Format" />
      <DropdownMenuContent align="start" className="w-52 p-1.5">
        <DropdownMenuItem
          onClick={() => editor?.chain().focus().toggleBold().run()}
        >
          Bold
          <DropdownMenuShortcut>⌘B</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => editor?.chain().focus().toggleItalic().run()}
        >
          Italic
          <DropdownMenuShortcut>⌘I</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => editor?.chain().focus().toggleUnderline().run()}
        >
          Underline
          <DropdownMenuShortcut>⌘U</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => editor?.chain().focus().toggleStrike().run()}
        >
          Strikethrough
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {/* Text colour submenu */}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Text colour</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-40 p-1.5">
            {TEXT_COLORS.map(({ label, value }) => (
              <DropdownMenuItem
                key={value}
                onClick={() => editor?.chain().focus().setColor(value).run()}
              >
                <span
                  className="mr-2 inline-block h-3 w-3 rounded-sm border border-border"
                  style={{ backgroundColor: value }}
                />
                {label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => editor?.chain().focus().unsetColor().run()}
            >
              Remove colour
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {/* Highlight submenu */}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Highlight</DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-40 p-1.5">
            {HIGHLIGHT_COLORS.map(({ label, value }) => (
              <DropdownMenuItem
                key={value}
                onClick={() =>
                  editor?.chain().focus().setHighlight({ color: value }).run()
                }
              >
                <span
                  className="mr-2 inline-block h-3 w-3 rounded-sm border border-border"
                  style={{ backgroundColor: value }}
                />
                {label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => editor?.chain().focus().unsetHighlight().run()}
            >
              Remove highlight
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onClick={() =>
            editor?.chain().focus().clearNodes().unsetAllMarks().run()
          }
        >
          Clear formatting
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── EditorMenuBar ─────────────────────────────────────────────────────────────

export function EditorMenuBar({
  editor,
  contractId,
  contractTitle,
  orgId,
  showRuler,
  showComments,
  onToggleRuler,
  onToggleComments,
  onToggleFindReplace,
  onExport,
}: EditorMenuBarProps) {
  return (
    <div className="flex items-center gap-1 px-4 py-0.5 border-b border-[var(--border-default)] bg-white">
      <FileMenu
        contractId={contractId}
        contractTitle={contractTitle}
        orgId={orgId}
        onExport={onExport}
      />
      <EditMenu editor={editor} onToggleFindReplace={onToggleFindReplace} />
      <ViewMenu
        showRuler={showRuler}
        showComments={showComments}
        onToggleRuler={onToggleRuler}
        onToggleComments={onToggleComments}
      />
      <InsertMenu editor={editor} />
      <FormatMenu editor={editor} />
    </div>
  );
}

// BACKLOG: Version history, Page setup, Suggesting mode, Viewing mode,
//          Image insertion, Tools menu, Zoom control, Print (already added but basic),
//          Find & Replace bar (requires @tiptap/extension-search-and-replace — Tiptap Pro),
//          Details modal (title, created at, last modified, org name),
//          Share with toast instead of alert,
//          Cut/Copy/Paste menu items (browser-native, no JS needed — hints only).
