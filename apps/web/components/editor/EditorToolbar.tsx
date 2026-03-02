"use client";

/**
 * EditorToolbar — the formatting bar above the contract editor.
 *
 * Groups (left to right):
 *   1. Text marks: Bold | Italic | Strikethrough
 *   2. Headings: H1 | H2 | H3
 *   3. Lists: Bullet | Ordered | Blockquote
 *   4. History: Undo | Redo
 *   5. Right-aligned: Import .docx | Export .docx
 *
 * Import flow:
 *   A hidden <input type="file"> is programmatically triggered. On selection,
 *   the file is POSTed to /api/contracts/[contractId]/import, and the returned
 *   Tiptap JSON is passed to `onImport`. The editor calls setContent(json).
 *
 * Export flow:
 *   editor.getHTML() → html-docx-js-typescript (loaded lazily, client-only)
 *   → Blob → URL.createObjectURL → anchor click. No server round-trip.
 */

import { useRef, useCallback } from "react";
import type { Editor } from "@tiptap/react";
import type { JSONContent } from "@tiptap/react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

interface EditorToolbarProps {
  editor: Editor | null;
  contractId: string;
  onImport: (json: JSONContent) => void;
}

// ─── Toolbar button with tooltip ──────────────────────────────────────────────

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
        <Button
          variant={isActive ? "secondary" : "ghost"}
          size="sm"
          onClick={onClick}
          disabled={disabled}
          aria-label={label}
          aria-pressed={isActive}
          className="h-8 w-8 p-0"
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">
        <p>{label}</p>
      </TooltipContent>
    </Tooltip>
  );
}

// ─── SVG icons ────────────────────────────────────────────────────────────────
// Inline SVGs keep the bundle small (no icon library dependency).

const BoldIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M6 4h8a4 4 0 0 1 0 8H6V4zm0 8h9a4 4 0 0 1 0 8H6v-8z" />
  </svg>
);
const ItalicIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M10 4h6l-1 2h-2l-4 12h2l-1 2H4l1-2h2L11 6H9l1-2z" />
  </svg>
);
const StrikeIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M17.154 14c.23.516.346 1.09.346 1.72 0 1.794-1.014 3.14-3.042 4.036C13.065 20.585 11.65 21 10.19 21c-1.65 0-3.099-.42-4.35-1.26C4.593 18.897 4 17.865 4 16.57l.002-.22h2.796l-.002.22c0 .574.27 1.074.81 1.5.54.425 1.23.638 2.07.638.55 0 1.056-.13 1.518-.39.461-.26.692-.636.692-1.13 0-.45-.157-.837-.47-1.158H4v-2h16v2h-2.846zM10.12 5c1.578 0 2.944.404 4.097 1.212C15.37 7.02 16 8.085 16 9.44l-.004.252h-2.796l.004-.252c0-.592-.27-1.084-.812-1.476C11.853 7.572 11.107 7.37 10.19 7.37c-.52 0-.988.12-1.402.362-.415.24-.623.564-.623.97 0 .343.153.65.457.92h3.478v2H4v-2h2.518C6.196 9.1 6 8.584 6 8c0-1.27.626-2.276 1.877-3.02C9.128 4.327 10.5 4 12 4c-.627 0-1.24.032-1.84.098L10.12 5z" />
  </svg>
);
const H1Icon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M13 20h-2v-7H4v7H2V4h2v7h7V4h2v16zm8-12l-2 1.5V20h-2V9.5L15 11V9l4-2.5V8z" />
  </svg>
);
const H2Icon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M4 4v7h7V4h2v16h-2v-7H4v7H2V4h2zm14.5 4c1.38 0 2.5 1.12 2.5 2.5 0 .73-.31 1.39-.81 1.85l-3.94 3.65H21V18h-6v-1.46l4.79-4.43c.22-.21.21-.55 0-.76-.14-.14-.34-.19-.53-.14l-.26.09c-.41.2-.86.3-1.33.3C16.12 11.6 15 10.48 15 9.1c0-1.38 1.12-2.5 2.5-2.5z" />
  </svg>
);
const H3Icon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M4 4v7h7V4h2v16h-2v-7H4v7H2V4h2zm16.5 4c1.38 0 2.5 1.12 2.5 2.5 0 .7-.29 1.33-.75 1.79l.28.21c.58.48.97 1.2.97 2 0 1.38-1.12 2.5-2.5 2.5-1.38 0-2.5-1.12-2.5-2.5h1.5c0 .55.45 1 1 1s1-.45 1-1-.45-1-1-1H19v-1.5h1c.55 0 1-.45 1-1s-.45-1-1-1-1 .45-1 1h-1.5C17.5 9.12 18.62 8 20 8z" />
  </svg>
);
const BulletListIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M8 4h13v2H8V4zm-5-.5h3v3H3v-3zm0 7h3v3H3v-3zm0 7h3v3H3v-3zM8 11h13v2H8v-2zm0 7h13v2H8v-2z" />
  </svg>
);
const OrderedListIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M2.5 4h2v.5h-1v1h1V6h-2V4zm0 7h1.8l-1.8 2.1V14h3v-1h-1.8l1.8-2.1V10h-3v1zm1 5h-1v1h1v1h-2v-4h2v2zm5-11h13v2H8.5V5zm0 7h13v2H8.5v-2zm0 7h13v2H8.5v-2z" />
  </svg>
);
const BlockquoteIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M4.583 17.321C3.553 16.227 3 15 3 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 0 1-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179zm10 0C13.553 16.227 13 15 13 13.011c0-3.5 2.457-6.637 6.03-8.188l.893 1.378c-3.335 1.804-3.987 4.145-4.247 5.621.537-.278 1.24-.375 1.929-.311 1.804.167 3.226 1.648 3.226 3.489a3.5 3.5 0 0 1-3.5 3.5c-1.073 0-2.099-.49-2.748-1.179z" />
  </svg>
);
const UndoIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M5.828 7l2.536 2.536L6.95 10.95 2 6l4.95-4.95 1.414 1.414L5.828 5H13a8 8 0 1 1 0 16H4v-2h9a6 6 0 1 0 0-12H5.828z" />
  </svg>
);
const RedoIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
    <path d="M18.172 7H11a6 6 0 1 0 0 12h9v2h-9a8 8 0 1 1 0-16h7.172l-2.536-2.536L17.05 1.05 22 6l-4.95 4.95-1.414-1.414L18.172 7z" />
  </svg>
);
const UploadIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="17 8 12 3 7 8" />
    <line x1="12" y1="3" x2="12" y2="15" />
  </svg>
);
const DownloadIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

// ─── EditorToolbar ────────────────────────────────────────────────────────────

export function EditorToolbar({ editor, contractId, onImport }: EditorToolbarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  // ── Import handler ──────────────────────────────────────────────────────────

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
        // Surface a non-blocking alert rather than crashing the editor.
        // Phase 2+ will replace this with a toast notification.
        const body = await res.json().catch(() => ({ error: "Unknown error" }));
        alert(`Import failed: ${body.error ?? "Unknown error"}`);
        return;
      }

      const { json } = await res.json();
      onImport(json);
    },
    [contractId, onImport]
  );

  // ── Export handler ──────────────────────────────────────────────────────────

  const handleExport = useCallback(async () => {
    if (!editor) return;
    const html = editor.getHTML();

    // html-docx-js-typescript is browser-only — loaded lazily to avoid SSR.
    const htmlDocx = await import("html-docx-js-typescript");

    // asBlob returns a Blob (in browser) or Buffer (in Node) depending on context.
    // We're always in a browser here (client component), so we cast to Blob.
    // The `{ orientation: "portrait" }` option sets the document orientation.
    const blobOrBuffer = await htmlDocx.asBlob(
      `<!DOCTYPE html><html><body>${html}</body></html>`,
      { orientation: "portrait" }
    );
    // In browser context, asBlob always returns a Blob (the Buffer branch only
    // fires in Node.js). We cast via `unknown` since TypeScript doesn't know
    // this is always a browser environment.
    const blob = blobOrBuffer as unknown as Blob;

    // Trigger browser download without a server round-trip.
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `contract-${contractId}.docx`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, [editor, contractId]);

  // ── Render ─────────────────────────────────────────────────────────────────

  if (!editor) return null;

  return (
    <div className="flex items-center gap-1 px-4 py-2 border-b border-[var(--border)] bg-white sticky top-0 z-10">
      {/* Group 1: Text marks */}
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
        label="Strikethrough"
        isActive={editor.isActive("strike")}
        onClick={() => editor.chain().focus().toggleStrike().run()}
      >
        <StrikeIcon />
      </ToolbarButton>

      <Separator orientation="vertical" className="h-5 mx-1" />

      {/* Group 2: Headings */}
      <ToolbarButton
        label="Heading 1"
        isActive={editor.isActive("heading", { level: 1 })}
        onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}
      >
        <H1Icon />
      </ToolbarButton>
      <ToolbarButton
        label="Heading 2"
        isActive={editor.isActive("heading", { level: 2 })}
        onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
      >
        <H2Icon />
      </ToolbarButton>
      <ToolbarButton
        label="Heading 3"
        isActive={editor.isActive("heading", { level: 3 })}
        onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}
      >
        <H3Icon />
      </ToolbarButton>

      <Separator orientation="vertical" className="h-5 mx-1" />

      {/* Group 3: Lists + Blockquote */}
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

      <Separator orientation="vertical" className="h-5 mx-1" />

      {/* Group 4: History */}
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

      {/* Spacer — pushes import/export to the right */}
      <div className="flex-1" />

      {/* Group 5: Import / Export */}
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            className="h-8 gap-1.5 text-xs"
          >
            <UploadIcon />
            Import .docx
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">
          <p>Replace editor content with a .docx file</p>
        </TooltipContent>
      </Tooltip>

      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleExport}
            className="h-8 gap-1.5 text-xs"
          >
            <DownloadIcon />
            Export .docx
          </Button>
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
