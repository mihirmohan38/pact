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

import { useCallback, useRef, useState, useEffect } from "react";
import { toast } from "sonner";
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
  MessageSquare,
  Pencil,
  Highlighter,
  ChevronDown,
  Minus,
  Plus,
  Eye,
  ChevronsUpDown,
  Indent,
  Outdent,
  Sparkles,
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

// ── Line spacing options (matches Google Docs) ──────────────────────────────

const LINE_SPACING_OPTIONS = [
  { label: "Single (1.0)", value: "1" },
  { label: "1.15", value: "1.15" },
  { label: "1.3", value: "1.3" },
  { label: "1.5", value: "1.5" },
  { label: "Double (2.0)", value: "2" },
] as const;

// ── Font family options (curated for legal documents) ───────────────────────

const FONT_FAMILY_OPTIONS = [
  { label: "Lora", value: "Lora" },
  { label: "Times New Roman", value: "Times New Roman" },
  { label: "Georgia", value: "Georgia" },
  { label: "Garamond", value: "Garamond" },
  { label: "Arial", value: "Arial" },
  { label: "Calibri", value: "Calibri" },
  { label: "Helvetica", value: "Helvetica" },
] as const;

// ── Font size presets (in pt, matching Word/GDocs common sizes) ─────────────

const FONT_SIZE_PRESETS = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36] as const;

// ── Props ────────────────────────────────────────────────────────────────────

import type { EditorMode } from "./ContractEditor";

interface EditorToolbarProps {
  editor: Editor | null;
  contractId: string;
  /** Current document-level font family (from DB). */
  docFont: string;
  /** Called when the user changes the document-level font. */
  onFontFamilyChange: (font: string) => void;
  /** Called with the imported Tiptap JSON, detected font, and page setup. */
  onImport: (json: JSONContent, docDefaultFont: string | null, pageSetup: { widthPx: number; heightPx: number; marginLeftPx: number; marginRightPx: number; marginTopPx: number; marginBottomPx: number } | null) => void;
  onExport: () => void;
  /** Trigger comment creation on the current text selection. */
  onAddComment?: () => void;
  /** Current editor mode (editing / suggesting / viewing). */
  editorMode?: EditorMode;
  /** Called when the user selects a different editor mode. */
  onModeChange?: (mode: EditorMode) => void;
  /** Open the annotations panel on the AI Review tab. */
  onOpenAiReview?: () => void;
  /** Current status of the AI review analysis. */
  reviewStatus?: "idle" | "loading" | "success" | "error";
  /** Whether the current AI review results are stale (document changed since analysis). */
  reviewStale?: boolean;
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
              : "text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)]",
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
  docFont,
  onFontFamilyChange,
  onImport,
  onExport,
  onAddComment,
  editorMode = "editing",
  onModeChange,
  onOpenAiReview,
  reviewStatus = "idle",
  reviewStale = false,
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

      const body = await res.json();
      onImport(body.json, body.docDefaultFont ?? null, body.pageSetup ?? null);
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
    <div className="flex items-center gap-0.5 px-3 py-1 border-b border-[var(--border-default)] bg-white overflow-x-auto">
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
              "text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)]",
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
                  "text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)]",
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

      {/* Group 2b: Font family picker */}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Font family"
                className={cn(
                  "inline-flex items-center justify-between gap-1 rounded px-2",
                  "h-[30px] min-w-[100px] max-w-[130px] text-[13px] font-normal truncate",
                  "text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)]",
                  "transition-colors duration-100",
                )}
              >
                <span className="truncate">
                  {docFont}
                </span>
                <ChevronDown size={10} className="shrink-0" />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom"><p>Font</p></TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-44 p-1.5">
          {FONT_FAMILY_OPTIONS.map(({ label, value }) => (
            <DropdownMenuItem
              key={value}
              onClick={() => {
                onFontFamilyChange(value);
                toast("Font applied");
              }}
              style={{ fontFamily: value }}
              className={docFont === value ? "bg-accent" : ""}
            >
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Group 2c: Font size controls */}
      <div className="flex items-center">
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label="Decrease font size"
              onClick={() => {
                const current = parseFloat(
                  (editor.getAttributes("textStyle").fontSize as string | undefined)?.replace("pt", "") ?? "12"
                );
                const smaller = FONT_SIZE_PRESETS.slice().reverse().find((s) => s < current) ?? FONT_SIZE_PRESETS[0];
                editor.chain().focus().setFontSize(`${smaller}pt`).run();
              }}
              className="inline-flex h-[30px] w-6 items-center justify-center rounded text-[var(--text-tertiary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)] transition-colors"
            >
              <Minus size={12} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom"><p>Decrease font size</p></TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              aria-label="Font size"
              className="w-8 text-center text-[13px] text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] rounded h-[30px] select-none tabular-nums transition-colors"
            >
              {(editor.getAttributes("textStyle").fontSize as string | undefined)?.replace("pt", "") ?? "12"}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-20 p-1.5 max-h-64 overflow-y-auto">
            {FONT_SIZE_PRESETS.map((size) => (
              <DropdownMenuItem
                key={size}
                onClick={() => editor.chain().focus().setFontSize(`${size}pt`).run()}
                className={
                  editor.getAttributes("textStyle").fontSize === `${size}pt`
                    ? "bg-accent"
                    : ""
                }
              >
                {size}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              aria-label="Increase font size"
              onClick={() => {
                const current = parseFloat(
                  (editor.getAttributes("textStyle").fontSize as string | undefined)?.replace("pt", "") ?? "12"
                );
                const larger = FONT_SIZE_PRESETS.find((s) => s > current) ?? FONT_SIZE_PRESETS[FONT_SIZE_PRESETS.length - 1];
                editor.chain().focus().setFontSize(`${larger}pt`).run();
              }}
              className="inline-flex h-[30px] w-6 items-center justify-center rounded text-[var(--text-tertiary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)] transition-colors"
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
                  "text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)]",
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
                  "text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)]",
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

      {/* Group 6b: Line spacing dropdown */}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Line spacing"
                className={cn(
                  "inline-flex items-center justify-center rounded shrink-0",
                  "h-[30px] w-[30px]",
                  "text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)]",
                  "transition-colors duration-100",
                )}
              >
                <ChevronsUpDown size={16} />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>Line spacing</p>
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-32 p-1.5">
          {LINE_SPACING_OPTIONS.map(({ label, value }) => (
            <DropdownMenuItem
              key={value}
              onClick={() => editor.chain().focus().setLineSpacing(value).run()}
              className={
                editor.getAttributes("paragraph").lineHeight === value
                  ? "bg-accent"
                  : ""
              }
            >
              {label}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => editor.chain().focus().setLineSpacing(null).run()}
          >
            Reset to default
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Group 6c: Indent / Outdent */}
      <ToolbarButton
        label="Decrease indent (⇧Tab)"
        onClick={() => {
          const current = parseInt(editor.getAttributes("paragraph").indentLeft ?? "0", 10);
          const newIndent = Math.max(0, current - 36);
          editor.chain().focus().updateAttributes("paragraph", {
            indentLeft: newIndent > 0 ? newIndent : null,
          }).run();
        }}
      >
        <Outdent size={18} />
      </ToolbarButton>
      <ToolbarButton
        label="Increase indent (Tab)"
        onClick={() => {
          const current = parseInt(editor.getAttributes("paragraph").indentLeft ?? "0", 10);
          editor.chain().focus().updateAttributes("paragraph", {
            indentLeft: current + 36,
          }).run();
        }}
      >
        <Indent size={18} />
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

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Group 8: Comment */}
      {onAddComment && (
        <ToolbarButton
          label="Add comment (⌘⌥M)"
          onClick={onAddComment}
        >
          <MessageSquare size={18} />
        </ToolbarButton>
      )}

      {/* Spacer — pushes right-aligned controls */}
      <div className="flex-1" />

      {/* AI Review button — opens annotations panel on AI Review tab */}
      {onOpenAiReview && (
        <AiReviewButton
          onOpenAiReview={onOpenAiReview}
          reviewStatus={reviewStatus}
          reviewStale={reviewStale}
        />
      )}

      <Separator orientation="vertical" className="h-4 mx-2" />

      {/* Editor mode dropdown — Editing / Suggesting / Viewing */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            aria-label="Editor mode"
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2.5",
              "h-[30px] text-[13px] font-medium",
              "text-[var(--text-secondary)] hover:bg-[var(--toolbar-btn-hover)] hover:text-[var(--text-primary)]",
              "transition-colors duration-100 border border-[var(--border-default)]",
              editorMode === "suggesting" && "text-primary border-primary/30 bg-[var(--color-sage-light)]/50",
              editorMode === "viewing" && "text-[var(--text-tertiary)]",
            )}
          >
            {editorMode === "editing" && <Pencil size={13} />}
            {editorMode === "suggesting" && <Pencil size={13} />}
            {editorMode === "viewing" && <Eye size={13} />}
            {editorMode === "editing" && "Editing"}
            {editorMode === "suggesting" && "Suggesting"}
            {editorMode === "viewing" && "Viewing"}
            <ChevronDown size={10} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          <DropdownMenuItem
            onClick={() => onModeChange?.("editing")}
            className={cn("cursor-pointer", editorMode === "editing" && "bg-accent")}
          >
            <Pencil size={13} className="mr-2" />
            Editing
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => onModeChange?.("suggesting")}
            className={cn("cursor-pointer", editorMode === "suggesting" && "bg-accent")}
          >
            <Pencil size={13} className="mr-2 text-primary" />
            Suggesting
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => onModeChange?.("viewing")}
            className={cn("cursor-pointer", editorMode === "viewing" && "bg-accent")}
          >
            <Eye size={13} className="mr-2" />
            Viewing
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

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

// ─── AiReviewButton ──────────────────────────────────────────────────────────

const AI_REVIEW_USED_KEY = "pact:ai-review-used";

/**
 * AI Review button with first-time hint popover.
 *
 * On first use (per browser), shows a pulse ring around the Sparkles icon
 * and a floating popover below it explaining what the button does.
 * The hint disappears permanently once the user runs their first AI review
 * (tracked via localStorage). Clicking "Got it" or the button itself also
 * dismisses the popover for the current session.
 */
function AiReviewButton({
  onOpenAiReview,
  reviewStatus,
  reviewStale,
}: {
  onOpenAiReview: () => void;
  reviewStatus: "idle" | "loading" | "success" | "error";
  reviewStale: boolean;
}) {
  const [showHint, setShowHint] = useState(false);

  // Check localStorage on mount — only show hint if user has never run AI review.
  useEffect(() => {
    try {
      if (!localStorage.getItem(AI_REVIEW_USED_KEY)) {
        setShowHint(true);
      }
    } catch {
      // localStorage unavailable (SSR, private browsing) — skip hint.
    }
  }, []);

  const handleClick = () => {
    setShowHint(false);
    onOpenAiReview();
  };

  const handleDismiss = (e: React.MouseEvent) => {
    e.stopPropagation();
    setShowHint(false);
  };

  // Visual state: stale results take priority over success
  const hasResults = reviewStatus === "success";
  const isStale = hasResults && reviewStale;
  const isLoading = reviewStatus === "loading";

  return (
    <div className="relative">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            aria-label="AI Review"
            onClick={handleClick}
            disabled={isLoading}
            className={cn(
              "relative inline-flex items-center gap-1.5 rounded-md px-3",
              "h-[30px] text-[13px] font-medium",
              "transition-colors duration-100",
              // State-dependent styles
              isLoading
                ? "bg-[oklch(0.95_0.01_250)] text-[oklch(0.45_0.03_250)] cursor-wait"
                : isStale
                  ? "bg-[oklch(0.94_0.04_75)] text-[oklch(0.35_0.08_60)] hover:bg-[oklch(0.90_0.05_75)]"
                  : hasResults
                    ? "bg-[oklch(0.95_0.03_145)] text-[oklch(0.35_0.10_145)] hover:bg-[oklch(0.91_0.04_145)]"
                    : "bg-[oklch(0.94_0.02_280)] text-[oklch(0.35_0.10_280)] hover:bg-[oklch(0.90_0.03_280)]",
            )}
          >
            {/* Pulse ring — only when hint is active */}
            {showHint && (
              <span className="absolute inset-0 rounded-md ring-2 ring-[var(--color-lavender)]/40 animate-pulse pointer-events-none" />
            )}
            {isLoading ? (
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
            ) : (
              <Sparkles size={13} strokeWidth={2.5} />
            )}
            <span>{isStale ? "Re-review" : "AI Review"}</span>
            {/* Stale dot indicator */}
            {isStale && (
              <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-[oklch(0.60_0.16_55)]" />
            )}
          </button>
        </TooltipTrigger>
        {!showHint && (
          <TooltipContent side="bottom">
            {isStale
              ? "Contract changed since last review — click to re-analyze"
              : hasResults
                ? "View AI review results"
                : "Analyze contract for risks and issues"}
          </TooltipContent>
        )}
      </Tooltip>

      {/* First-time hint popover */}
      {showHint && (
        <div className="absolute top-full right-0 mt-2 z-50 w-[220px] rounded-lg bg-white border border-[var(--border-default)] shadow-[0_1px_3px_rgba(120,100,80,0.08)] p-4 animate-in fade-in slide-in-from-top-1 duration-200">
          <p className="text-[13px] text-foreground leading-relaxed">
            Click to analyze this contract for risks, one-sided terms, and missing clauses.
          </p>
          <button
            onClick={handleDismiss}
            className="mt-3 text-xs font-medium text-primary hover:text-primary/80 transition-colors duration-150"
          >
            Got it
          </button>
        </div>
      )}
    </div>
  );
}

/** Mark AI review as used — call after first successful analysis. */
export function markAiReviewUsed(): void {
  try {
    localStorage.setItem(AI_REVIEW_USED_KEY, "1");
  } catch {
    // localStorage unavailable — no-op.
  }
}
