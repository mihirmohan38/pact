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
            "h-[34px] w-[34px] transition-colors duration-100",
            isActive
              ? "bg-[var(--toolbar-btn-active)] text-primary"
              : "text-foreground/80 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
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

// ── SVG icons ─────────────────────────────────────────────────────────────────
// Inline SVGs keep the bundle small (no icon library dependency).

const BoldIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M6 4h8a4 4 0 0 1 0 8H6V4zm0 8h9a4 4 0 0 1 0 8H6v-8z" />
  </svg>
);
const ItalicIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M10 4h6l-1 2h-2l-4 12h2l-1 2H4l1-2h2L11 6H9l1-2z" />
  </svg>
);
const UnderlineIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M8 3v9a4 4 0 0 0 8 0V3h2v9a6 6 0 0 1-12 0V3h2zm-2 17v2h12v-2H6z" />
  </svg>
);
const StrikeIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.154 14c.23.516.346 1.09.346 1.72 0 1.794-1.014 3.14-3.042 4.036C13.065 20.585 11.65 21 10.19 21c-1.65 0-3.099-.42-4.35-1.26C4.593 18.897 4 17.865 4 16.57l.002-.22h2.796l-.002.22c0 .574.27 1.074.81 1.5.54.425 1.23.638 2.07.638.55 0 1.056-.13 1.518-.39.461-.26.692-.636.692-1.13 0-.45-.157-.837-.47-1.158H4v-2h16v2h-2.846zM10.12 5c1.578 0 2.944.404 4.097 1.212C15.37 7.02 16 8.085 16 9.44l-.004.252h-2.796l.004-.252c0-.592-.27-1.084-.812-1.476C11.853 7.572 11.107 7.37 10.19 7.37c-.52 0-.988.12-1.402.362-.415.24-.623.564-.623.97 0 .343.153.65.457.92h3.478v2H4v-2h2.518C6.196 9.1 6 8.584 6 8c0-1.27.626-2.276 1.877-3.02C9.128 4.327 10.5 4 12 4c-.627 0-1.24.032-1.84.098L10.12 5z" />
  </svg>
);
const BulletListIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M8 4h13v2H8V4zm-5-.5h3v3H3v-3zm0 7h3v3H3v-3zm0 7h3v3H3v-3zM8 11h13v2H8v-2zm0 7h13v2H8v-2z" />
  </svg>
);
const OrderedListIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M2.5 4h2v.5h-1v1h1V6h-2V4zm0 7h1.8l-1.8 2.1V14h3v-1h-1.8l1.8-2.1V10h-3v1zm1 5h-1v1h1v1h-2v-4h2v2zm5-11h13v2H8.5V5zm0 7h13v2H8.5v-2zm0 7h13v2H8.5v-2z" />
  </svg>
);
const BlockquoteIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M4.583 17.321C3.553 16.227 3 15 3 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 0 1-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179zm10 0C13.553 16.227 13 15 13 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 0 1-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179z" />
  </svg>
);
const UndoIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M5.828 7l2.536 2.536L6.95 10.95 2 6l4.95-4.95 1.414 1.414L5.828 5H13a8 8 0 1 1 0 16H4v-2h9a6 6 0 1 0 0-12H5.828z" />
  </svg>
);
const RedoIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M18.172 7H11a6 6 0 1 0 0 12h9v2h-9a8 8 0 1 1 0-16h7.172l-2.536-2.536L17.05 1.05 22 6l-4.95 4.95-1.414-1.414L18.172 7z" />
  </svg>
);
const UploadIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
);
const DownloadIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);
const LinkIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </svg>
);
const AlignLeftIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M3 4h18v2H3V4zm0 4h12v2H3V8zm0 4h18v2H3v-2zm0 4h12v2H3v-2z" />
  </svg>
);
const AlignCenterIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M3 4h18v2H3V4zm3 4h12v2H6V8zm-3 4h18v2H3v-2zm3 4h12v2H6v-2z" />
  </svg>
);
const AlignRightIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
    <path d="M3 4h18v2H3V4zm6 4h12v2H9V8zm-6 4h18v2H3v-2zm6 4h12v2H9v-2z" />
  </svg>
);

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

  return (
    <div className="flex items-center gap-0.5 px-5 py-2 border-b border-[var(--border)] bg-white sticky top-0 z-10 flex-wrap">
      {/* Group 1: History */}
      <ToolbarButton
        label="Undo (⌘Z)"
        onClick={() => editor.chain().focus().undo().run()}
        disabled={!editor.can().undo()}
      >
        <UndoIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Redo (⌘⇧Z)"
        onClick={() => editor.chain().focus().redo().run()}
        disabled={!editor.can().redo()}
      >
        <RedoIcon />
      </ToolbarButton>

      <Separator orientation="vertical" className="h-[18px] mx-3" />

      {/* Group 2: Paragraph style dropdown */}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Paragraph style"
                className={cn(
                  "inline-flex items-center justify-center gap-1 rounded px-2",
                  "h-[34px] min-w-[130px] text-[15px] font-normal",
                  "text-foreground/80 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
                  "transition-colors duration-100",
                )}
              >
                <span>{currentStyleLabel(editor)}</span>
                <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M7 10l5 5 5-5z" />
                </svg>
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            <p>Paragraph style</p>
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent align="start" className="w-36">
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

      <Separator orientation="vertical" className="h-[18px] mx-3" />

      {/* Group 3: Text marks */}
      <ToolbarButton
        label="Bold (⌘B)"
        isActive={editor.isActive("bold")}
        onClick={() => editor.chain().focus().toggleBold().run()}
      >
        <BoldIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Italic (⌘I)"
        isActive={editor.isActive("italic")}
        onClick={() => editor.chain().focus().toggleItalic().run()}
      >
        <ItalicIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Underline (⌘U)"
        isActive={editor.isActive("underline")}
        onClick={() => editor.chain().focus().toggleUnderline().run()}
      >
        <UnderlineIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Strikethrough"
        isActive={editor.isActive("strike")}
        onClick={() => editor.chain().focus().toggleStrike().run()}
      >
        <StrikeIcon />
      </ToolbarButton>

      <Separator orientation="vertical" className="h-[18px] mx-3" />

      {/* Group 4: Text colour dropdown */}
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                aria-label="Text colour"
                className={cn(
                  "inline-flex items-center justify-center rounded shrink-0",
                  "h-[34px] w-[34px] relative",
                  "text-foreground/80 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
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
        <DropdownMenuContent align="start" className="w-40">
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
                  "h-[34px] w-[34px] relative",
                  "text-foreground/80 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
                  "transition-colors duration-100",
                )}
              >
                <span className="text-xs font-bold leading-none">✏</span>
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
        <DropdownMenuContent align="start" className="w-40">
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

      <Separator orientation="vertical" className="h-[18px] mx-3" />

      {/* Group 5: Link — inline popover */}
      <div className="relative">
        <ToolbarButton
          label="Insert link (⌘K)"
          isActive={editor.isActive("link")}
          onClick={() => setShowLinkPopover((v) => !v)}
        >
          <LinkIcon />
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

      <Separator orientation="vertical" className="h-[18px] mx-3" />

      {/* Group 6: Text alignment */}
      <ToolbarButton
        label="Align left"
        isActive={editor.isActive({ textAlign: "left" })}
        onClick={() => editor.chain().focus().setTextAlign("left").run()}
      >
        <AlignLeftIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Align centre"
        isActive={editor.isActive({ textAlign: "center" })}
        onClick={() => editor.chain().focus().setTextAlign("center").run()}
      >
        <AlignCenterIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Align right"
        isActive={editor.isActive({ textAlign: "right" })}
        onClick={() => editor.chain().focus().setTextAlign("right").run()}
      >
        <AlignRightIcon />
      </ToolbarButton>

      <Separator orientation="vertical" className="h-[18px] mx-3" />

      {/* Group 7: Lists + Blockquote */}
      <ToolbarButton
        label="Bullet list"
        isActive={editor.isActive("bulletList")}
        onClick={() => editor.chain().focus().toggleBulletList().run()}
      >
        <BulletListIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Ordered list"
        isActive={editor.isActive("orderedList")}
        onClick={() => editor.chain().focus().toggleOrderedList().run()}
      >
        <OrderedListIcon />
      </ToolbarButton>
      <ToolbarButton
        label="Blockquote"
        isActive={editor.isActive("blockquote")}
        onClick={() => editor.chain().focus().toggleBlockquote().run()}
      >
        <BlockquoteIcon />
      </ToolbarButton>

      {/* Spacer — pushes import/export to the right */}
      <div className="flex-1" />

      {/* Group 8: Import / Export */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-3",
              "h-[34px] text-[14px]",
              "text-foreground/80 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
              "transition-colors duration-100",
            )}
          >
            <UploadIcon />
            Import .docx
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>Replace editor content with a .docx file</p>
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={onExport}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-3",
              "h-[34px] text-[14px]",
              "text-foreground/80 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
              "transition-colors duration-100",
            )}
          >
            <DownloadIcon />
            Export .docx
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>Download as a Word document</p>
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
