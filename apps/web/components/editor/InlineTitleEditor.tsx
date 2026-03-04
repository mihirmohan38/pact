"use client";

/**
 * InlineTitleEditor — click-to-edit contract title in the editor header.
 *
 * Behaviour:
 *   - At rest: renders as a plain-looking span (text-sm font-medium).
 *   - On click: the span turns into a transparent-background input.
 *   - On blur (or Enter): PATCHes /api/contracts/[contractId] with { title }.
 *     Optimistic update — the UI shows the new title immediately and reverts
 *     to the previous value if the server returns an error.
 *   - On Escape: cancels the edit and restores the previous title.
 *
 * The input has `id="inline-title-editor"` so EditorMenuBar's File → Rename
 * action can programmatically focus it.
 */

import { useCallback, useRef, useState } from "react";

interface InlineTitleEditorProps {
  contractId: string;
  initialTitle: string;
}

export function InlineTitleEditor({
  contractId,
  initialTitle,
}: InlineTitleEditorProps) {
  const [title, setTitle] = useState(initialTitle);
  const [isEditing, setIsEditing] = useState(false);
  // Keep a stable ref to the value at edit-start so we can revert on error.
  const committedTitleRef = useRef(initialTitle);

  // ── Start editing ───────────────────────────────────────────────────────────

  const handleClick = useCallback(() => {
    setIsEditing(true);
  }, []);

  // ── Save on blur or Enter ───────────────────────────────────────────────────

  const handleSave = useCallback(async () => {
    setIsEditing(false);

    const trimmed = title.trim();
    // Nothing to save if the title hasn't changed.
    if (trimmed === committedTitleRef.current) return;
    // Prevent saving an empty title.
    if (!trimmed) {
      setTitle(committedTitleRef.current);
      return;
    }

    // Optimistic update: treat the trimmed value as committed immediately.
    committedTitleRef.current = trimmed;
    setTitle(trimmed);

    try {
      const res = await fetch(`/api/contracts/${contractId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok) throw new Error("PATCH failed");
    } catch {
      // Server error — revert to the previous committed value.
      setTitle(committedTitleRef.current);
    }
  }, [contractId, title]);

  // ── Cancel on Escape ────────────────────────────────────────────────────────

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Enter") {
        e.currentTarget.blur(); // triggers handleSave via onBlur
      } else if (e.key === "Escape") {
        setTitle(committedTitleRef.current);
        setIsEditing(false);
      }
    },
    []
  );

  // ── Render ──────────────────────────────────────────────────────────────────

  if (isEditing) {
    return (
      <input
        id="inline-title-editor"
        type="text"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onBlur={handleSave}
        onKeyDown={handleKeyDown}
        // autoFocus so the user can start typing immediately.
        autoFocus
        className={[
          "max-w-xs truncate text-[15px] font-medium text-foreground",
          "bg-transparent border-0 outline-none",
          "border-b border-primary focus:border-primary",
          "px-0 py-0",
        ].join(" ")}
        aria-label="Contract title"
      />
    );
  }

  return (
    <span
      id="inline-title-editor"
      role="button"
      tabIndex={0}
      onClick={handleClick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") handleClick();
      }}
      title="Click to rename"
      className={[
        "max-w-xs truncate text-[15px] font-medium text-foreground",
        "cursor-text rounded px-0.5 py-0",
        "hover:bg-accent transition-colors",
      ].join(" ")}
    >
      {title}
    </span>
  );
}
