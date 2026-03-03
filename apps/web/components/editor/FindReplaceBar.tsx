"use client";

/**
 * FindReplaceBar — the slide-in find-and-replace bar below the toolbar.
 *
 * IMPORTANT — BACKLOG:
 *   Full find-and-replace with match highlighting requires
 *   @tiptap/extension-search-and-replace, which is a Tiptap Pro extension
 *   (not available on npm without a Pro licence).
 *
 *   For now this component renders the full UI but the find/replace commands
 *   are stubbed as no-ops with an informational banner. When the Pro extension
 *   is added, remove the stub and wire up the real commands.
 *
 * Triggered by: Edit menu → "Find & replace" (⌘⇧H).
 * Dismissed by: clicking ✕ or pressing Escape.
 *
 * Real commands to wire when Pro extension is available:
 *   editor.commands.setSearchTerm(term)
 *   editor.commands.setReplaceTerm(term)
 *   editor.commands.nextSearchResult()
 *   editor.commands.previousSearchResult()
 *   editor.commands.replaceCurrentSearchResult()
 *   editor.commands.replaceAllSearchResults()
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

interface FindReplaceBarProps {
  editor: Editor | null;
  onClose: () => void;
}

export function FindReplaceBar({ editor: _editor, onClose }: FindReplaceBarProps) {
  const [findTerm, setFindTerm] = useState("");
  const [replaceTerm, setReplaceTerm] = useState("");
  const findInputRef = useRef<HTMLInputElement>(null);

  // Autofocus the find input when the bar opens.
  useEffect(() => {
    findInputRef.current?.focus();
  }, []);

  // Dismiss on Escape from either input.
  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    },
    [onClose]
  );

  return (
    <div
      className="flex items-center gap-2 px-4 py-2 border-b border-border bg-muted text-sm"
      onKeyDown={handleKeyDown}
    >
      {/* Find section */}
      <span className="shrink-0 text-xs font-medium text-muted-foreground w-10">
        Find
      </span>
      <Input
        ref={findInputRef}
        value={findTerm}
        onChange={(e) => setFindTerm(e.target.value)}
        placeholder="Search…"
        className="h-7 w-48 text-xs"
        aria-label="Find text"
      />
      {/* Match navigation — stubbed (requires Tiptap Pro) */}
      <Button
        variant="ghost"
        size="sm"
        className="h-7 w-7 p-0"
        aria-label="Previous match"
        title="Previous match (requires Tiptap Pro)"
        disabled
      >
        ◀
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 w-7 p-0"
        aria-label="Next match"
        title="Next match (requires Tiptap Pro)"
        disabled
      >
        ▶
      </Button>

      <span className="mx-1 h-4 w-px bg-border shrink-0" />

      {/* Replace section */}
      <span className="shrink-0 text-xs font-medium text-muted-foreground w-12">
        Replace
      </span>
      <Input
        value={replaceTerm}
        onChange={(e) => setReplaceTerm(e.target.value)}
        placeholder="Replace with…"
        className="h-7 w-48 text-xs"
        aria-label="Replace with"
      />
      <Button
        variant="ghost"
        size="sm"
        className="h-7 text-xs"
        title="Replace current (requires Tiptap Pro)"
        disabled
      >
        Replace
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-7 text-xs"
        title="Replace all (requires Tiptap Pro)"
        disabled
      >
        All
      </Button>

      <span className="ml-auto text-xs text-muted-foreground italic">
        Requires Tiptap Pro
      </span>

      {/* Close button */}
      <Button
        variant="ghost"
        size="sm"
        className="h-7 w-7 p-0 ml-1"
        onClick={onClose}
        aria-label="Close find and replace"
      >
        ✕
      </Button>
    </div>
  );
}
