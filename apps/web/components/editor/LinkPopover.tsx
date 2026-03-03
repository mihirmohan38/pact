"use client";

/**
 * LinkPopover — inline floating popover for link URL input.
 *
 * Appears when:
 *   - User clicks the "Link" toolbar button (open = true, no existing link)
 *   - User selects text that contains a link (open = true, existingHref set)
 *
 * Contains:
 *   - URL input (autofocused)
 *   - "Apply" button — calls editor.commands.setLink({ href })
 *   - "Remove link" button (only shown if an existing link is set)
 *
 * Implementation note:
 *   This is a simple absolutely-positioned div rather than a Radix Popover
 *   to avoid adding a new shadcn component. It closes when focus leaves the
 *   popover container (onBlur with relatedTarget check).
 *
 * Usage (from EditorToolbar):
 *   <div className="relative">
 *     <LinkButton onClick={openLinkPopover} />
 *     {showLinkPopover && (
 *       <LinkPopover
 *         editor={editor}
 *         existingHref={currentLinkHref}
 *         onClose={() => setShowLinkPopover(false)}
 *       />
 *     )}
 *   </div>
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface LinkPopoverProps {
  editor: Editor | null;
  /** The href of the currently-selected link, if any. */
  existingHref?: string;
  onClose: () => void;
}

export function LinkPopover({ editor, existingHref, onClose }: LinkPopoverProps) {
  const [href, setHref] = useState(existingHref ?? "");
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Autofocus input on open.
  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Close when focus leaves the popover entirely.
  const handleBlur = useCallback(
    (e: React.FocusEvent<HTMLDivElement>) => {
      if (!containerRef.current?.contains(e.relatedTarget as Node)) {
        onClose();
      }
    },
    [onClose]
  );

  const handleApply = useCallback(() => {
    if (!editor) return;
    const url = href.trim();
    if (!url) return;
    const finalHref = url.startsWith("http") ? url : `https://${url}`;
    editor.chain().focus().extendMarkRange("link").setLink({ href: finalHref }).run();
    onClose();
  }, [editor, href, onClose]);

  const handleRemove = useCallback(() => {
    if (!editor) return;
    editor.chain().focus().extendMarkRange("link").unsetLink().run();
    onClose();
  }, [editor, onClose]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter") handleApply();
      if (e.key === "Escape") onClose();
    },
    [handleApply, onClose]
  );

  return (
    <div
      ref={containerRef}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      className={[
        "absolute top-full left-0 z-50 mt-1",
        "flex items-center gap-2 p-2",
        "rounded-md border border-border bg-popover shadow-md",
        "w-72",
      ].join(" ")}
    >
      <Input
        ref={inputRef}
        type="url"
        value={href}
        onChange={(e) => setHref(e.target.value)}
        placeholder="https://…"
        className="h-7 flex-1 text-xs"
        aria-label="Link URL"
      />
      <Button
        size="sm"
        className="h-7 text-xs"
        onClick={handleApply}
      >
        Apply
      </Button>
      {existingHref && (
        <Button
          variant="ghost"
          size="sm"
          className="h-7 text-xs text-destructive hover:text-destructive"
          onClick={handleRemove}
        >
          Remove
        </Button>
      )}
    </div>
  );
}
