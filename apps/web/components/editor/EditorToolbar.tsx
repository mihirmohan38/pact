"use client";

/**
 * EditorToolbar — the formatting bar below the menu bar.
 *
 * Groups (left to right):
 *   1. History:       Undo | Redo
 *   2. Style:         Paragraph style dropdown (Normal / H1 / H2 / H3)
 *   3. Text marks:    Bold | Italic | Underline | Strikethrough
 *   4. Colour:        Text colour dropdown | Highlight colour dropdown
 *   5. Link:          Link button (opens inline LinkPopover)
 *   6. Alignment:     Left | Centre | Right
 *   7. Lists:         Bullet | Ordered | Blockquote
 *   8. Right-aligned: Import .docx | Export .docx
 *
 * Import flow:
 *   A hidden <input type="file"> is programmatically triggered. On selection,
 *   the file is POSTed to /api/contracts/[contractId]/import, and the returned
 *   Tiptap JSON is passed to `onImport`. The editor calls setContent(json).
 *
 * Export flow:
 *   Delegated to the `onExport` prop (handler lives in ContractEditor so it
 *   can also be called from the File menu → Download item).
 */

import { useCallback, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/react";
import {
  Undo2,
  Redo2,
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Link2,
  AlignLeft,
  AlignCenter,
  AlignRight,
  List,
  ListOrdered,
  Quote,
  Upload,
  Download,
  Pencil,
  Highlighter,
  ChevronDown,
  Minus,
  Plus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LinkPopover } from "./LinkPopover";
import { TEXT_COLORS, HIGHLIGHT_COLORS } from "./EditorMenuBar";

// ── Props ────────────────────────────────────────────────────────────────────

interface EditorToolbarProps {
  editor: Editor | null;
  contractId: string;
  onImport: (json: JSONContent) => void;
  onExport: () => void;
}

// ── ToolbarButton ─────────────────────────────────────────────────────────────

interface ToolbarButtonProps {
  label: string;
  isActive?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

function ToolbarButton({
  label,
  isActive = false,
  disabled = false,
  onClick,
  children,
}: ToolbarButtonProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={isActive}
          className={cn(
            "inline-flex items-center justify-center rounded shrink-0",
            // GDocs uses ~30px buttons — more compact than the previous 34px
            "h-[30px] w-[30px] transition-colors duration-100",
            isActive
              ? "bg-[var(--toolbar-btn-active)] text-primary"
              : "text-foreground/70 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
            disabled && "opacity-40 pointer-events-none",
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  );
}

// Icons are provided by lucide-react (imported above).
// The text-colour button uses a custom inline SVG because lucide has no
// direct equivalent for "A with a coloured underline bar".

// ── Paragraph style labels ────────────────────────────────────────────────────

type StyleOption = {
  label: string;
  isActive: (editor: Editor) => boolean;
  apply: (editor: Editor) => void;
};

const STYLE_OPTIONS: StyleOption[] = [
  {
    label: "Normal text",
    isActive: (e) =>
      !e.isActive("heading", { level: 1 }) &&
      !e.isActive("heading", { level: 2 }) &&
      !e.isActive("heading", { level: 3 }),
    apply: (e) => e.chain().focus().setParagraph().run(),
  },
  {
    label: "Heading 1",
    isActive: (e) => e.isActive("heading", { level: 1 }),
    apply: (e) => e.chain().focus().toggleHeading({ level: 1 }).run(),
  },
  {
    label: "Heading 2",
    isActive: (e) => e.isActive("heading", { level: 2 }),
    apply: (e) => e.chain().focus().toggleHeading({ level: 2 }).run(),
  },
  {
    label: "Heading 3",
    isActive: (e) => e.isActive("heading", { level: 3 }),
    apply: (e) => e.chain().focus().toggleHeading({ level: 3 }).run(),
  },
];

function currentStyleLabel(editor: Editor): string {
  return (
    STYLE_OPTIONS.find((opt) => opt.isActive(editor))?.label ?? "Normal text"
  );
}

// ── ColourSwatchButton ────────────────────────────────────────────────────────
// Compact colour swatch for use inside dropdown menus.

function ColourSwatchButton({
  label,
  value,
  onClick,
}: {
  label: string;
  value: string;
  onClick: () => void;
}) {
  return (
    <DropdownMenuItem onClick={onClick}>
      <span
        className="mr-2 inline-block h-3 w-3 rounded-sm border border-border"
        style={{ backgroundColor: value }}
      />
      {label}
    </DropdownMenuItem>
  );
}

// ── EditorToolbar ─────────────────────────────────────────────────────────────

export function EditorToolbar({
  editor,
  contractId,
  onImport,
  onExport,
}: EditorToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [showLinkPopover, setShowLinkPopover] = useState(false);

  // ── Import handler ────────────────────────────────────────────────────────

  const handleFileChange = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;

      // Reset the input so the same file can be re-imported if needed.
      e.target.value = "";

      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch(`/api/contracts/${contractId}/import`, {
        method: "POST",
        body: formData,
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Unknown error" }));
        alert(`Import failed: ${body.error ?? "Unknown error"}`);
        return;
      }

      const { json } = await res.json();
      onImport(json);
    },
    [contractId, onImport]
  );

  // ── Link popover ───────────────────────────────────────────────────────────

  // Current href of the selected link (empty string if no link is active).
  const existingLinkHref = editor?.isActive("link")
    ? (editor.getAttributes("link").href as string | undefined) ?? ""
    : undefined;

  // ── Render ─────────────────────────────────────────────────────────────────

  if (!editor) return null;

  // NOTE: no sticky here — ContractEditor's sticky chrome wrapper handles it
  return (
    <div className="flex items-center gap-0.5 px-3 py-1 border-b border-[var(--border)] bg-white overflow-x-auto">
      {/* Group 1: History */}
      <ToolbarButton
        label="Undo (⌘Z)"
        onClick={() => editor.chain().focus().undo().run()}
        disabled={!editor.can().undo()}
      >
        <Undo2 size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Redo (⌘⇧Z)"
        onClick={() => editor.chain().focus().redo().run()}
        disabled={!editor.can().redo()}
      >
        <Redo2 size={18} />
      </ToolbarButton>

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Group 1b: Zoom display — decorative (GDocs style) */}
      {/* BACKLOG: wire up to actual zoom level when Tiptap supports viewport scaling */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            aria-label="Zoom level"
            className={cn(
              "inline-flex items-center gap-0.5 rounded px-1.5",
              "h-[30px] min-w-[56px] text-[13px] font-normal",
              "text-foreground/70 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
              "transition-colors duration-100",
            )}
          >
            100%
            <ChevronDown size={10} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>Zoom</p>
        </TooltipContent>
      </Tooltip>

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Group 2: Paragraph style dropdown */}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Paragraph style"
                className={cn(
                  "inline-flex items-center justify-between gap-1 rounded px-2",
                  "h-[30px] min-w-[120px] text-[13px] font-normal",
                  "text-foreground/70 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
                  "transition-colors duration-100",
                )}
              >
                <span>{currentStyleLabel(editor)}</span>
                <ChevronDown size={10} />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>Paragraph style</p>
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-36 p-1.5">
          {STYLE_OPTIONS.map((opt) => (
            <DropdownMenuItem
              key={opt.label}
              onClick={() => opt.apply(editor)}
              className={opt.isActive(editor) ? "bg-accent" : ""}
            >
              {opt.label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Group 2b: Font size controls — decorative (GDocs style) */}
      {/* BACKLOG: requires @tiptap/extension-font-size — wire up when added */}
      <div className="flex items-center">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label="Decrease font size"
              className="inline-flex h-[30px] w-6 items-center justify-center rounded text-foreground/60 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground transition-colors"
            >
              <Minus size={12} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom"><p>Decrease font size</p></TooltipContent>
        </Tooltip>
        <span className="w-7 text-center text-[13px] text-foreground/70 select-none tabular-nums">
          12
        </span>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label="Increase font size"
              className="inline-flex h-[30px] w-6 items-center justify-center rounded text-foreground/60 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground transition-colors"
            >
              <Plus size={12} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom"><p>Increase font size</p></TooltipContent>
        </Tooltip>
      </div>

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Group 3: Text marks */}
      <ToolbarButton
        label="Bold (⌘B)"
        isActive={editor.isActive("bold")}
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        <Bold size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Italic (⌘I)"
        isActive={editor.isActive("italic")}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <Italic size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Underline (⌘U)"
        isActive={editor.isActive("underline")}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
      >
        <Underline size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Strikethrough"
        isActive={editor.isActive("strike")}
        onClick={() => editor.chain().focus().toggleStrike().run()}
      >
        <Strikethrough size={18} />
      </ToolbarButton>

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Group 4: Text colour dropdown */}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Text colour"
                className={cn(
                  "inline-flex items-center justify-center rounded shrink-0",
                  "h-[30px] w-[30px] relative",
                  "text-foreground/70 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
                  "transition-colors duration-100",
                )}
              >
                {/* A letter with a coloured underline to indicate active colour */}
                <span className="text-xs font-bold leading-none">A</span>
                <span
                  className="absolute bottom-1 left-1.5 right-1.5 h-0.5 rounded"
                  style={{
                    backgroundColor:
                      (editor.getAttributes("textStyle").color as string | undefined) ??
                      "currentColor",
                  }}
                />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>Text colour</p>
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-40 p-1.5">
          {TEXT_COLORS.map(({ label, value }) => (
            <ColourSwatchButton
              key={value}
              label={label}
              value={value}
              onClick={() => editor.chain().focus().setColor(value).run()}
            />
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => editor.chain().focus().unsetColor().run()}
          >
            Remove colour
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Group 4b: Highlight colour dropdown */}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Highlight colour"
                className={cn(
                  "inline-flex items-center justify-center rounded shrink-0",
                  "h-[30px] w-[30px] relative",
                  "text-foreground/70 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
                  "transition-colors duration-100",
                )}
              >
                <Highlighter size={16} />
                <span
                  className="absolute bottom-1 left-1.5 right-1.5 h-0.5 rounded"
                  style={{
                    backgroundColor:
                      (editor.getAttributes("highlight").color as string | undefined) ??
                      "#fff9c4",
                  }}
                />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>Highlight colour</p>
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-40 p-1.5">
          {HIGHLIGHT_COLORS.map(({ label, value }) => (
            <ColourSwatchButton
              key={value}
              label={label}
              value={value}
              onClick={() =>
                editor.chain().focus().setHighlight({ color: value }).run()
              }
            />
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => editor.chain().focus().unsetHighlight().run()}
          >
            Remove highlight
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Group 5: Link — inline popover */}
      <div className="relative">
        <ToolbarButton
          label="Insert link (⌘K)"
          isActive={editor.isActive("link")}
          onClick={() => setShowLinkPopover((v) => !v)}
        >
          <Link2 size={18} />
        </ToolbarButton>
        {showLinkPopover && (
          <LinkPopover
            editor={editor}
            {...(existingLinkHref !== undefined
              ? { existingHref: existingLinkHref }
              : {})}
            onClose={() => setShowLinkPopover(false)}
          />
        )}
      </div>

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Group 6: Text alignment */}
      <ToolbarButton
        label="Align left"
        isActive={editor.isActive({ textAlign: "left" })}
        onClick={() => editor.chain().focus().setTextAlign("left").run()}
      >
        <AlignLeft size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Align centre"
        isActive={editor.isActive({ textAlign: "center" })}
        onClick={() => editor.chain().focus().setTextAlign("center").run()}
      >
        <AlignCenter size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Align right"
        isActive={editor.isActive({ textAlign: "right" })}
        onClick={() => editor.chain().focus().setTextAlign("right").run()}
      >
        <AlignRight size={18} />
      </ToolbarButton>

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Group 7: Lists + Blockquote */}
      <ToolbarButton
        label="Bullet list"
        isActive={editor.isActive("bulletList")}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        <List size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Ordered list"
        isActive={editor.isActive("orderedList")}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      >
        <ListOrdered size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Blockquote"
        isActive={editor.isActive("blockquote")}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
      >
        <Quote size={18} />
      </ToolbarButton>

      {/* Spacer — pushes import/export + editing mode to the right */}
      <div className="flex-1" />

      {/* Group 8: Import / Export — compact icon+text buttons */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              "inline-flex items-center gap-1 rounded px-2",
              "h-[30px] text-[12px]",
              "text-foreground/60 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
              "transition-colors duration-100",
            )}
          >
            <Upload size={14} />
            Import
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>Import .docx — replaces editor content</p>
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={onExport}
            className={cn(
              "inline-flex items-center gap-1 rounded px-2",
              "h-[30px] text-[12px]",
              "text-foreground/60 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
              "transition-colors duration-100",
            )}
          >
            <Download size={14} />
            Export
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>Export as .docx Word document</p>
        </TooltipContent>
      </Tooltip>

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Editing mode — static chip (GDocs style, far right of toolbar) */}
      {/* BACKLOG: wire up Suggesting / Viewing modes when track-changes is built */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            aria-label="Editing mode"
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2.5",
              "h-[30px] text-[13px] font-medium",
              "text-foreground/70 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
              "transition-colors duration-100 border border-border/60",
            )}
          >
            <Pencil size={13} />
            Editing
            <ChevronDown size={10} />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>Editing mode (Suggesting / Viewing — coming soon)</p>
        </TooltipContent>
      </Tooltip>

      {/* Hidden file input — triggered programmatically by the Import button */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden
      />
    </div>
  );
}
