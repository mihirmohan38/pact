"use client";

/**
 * CommentsPanel — the right-side comments panel in the editor.
 *
 * Phase 1 ships the empty-state chrome only. The actual comment data
 * (threads, replies, visibility) will be wired up in Phase 2 once the
 * comment anchoring extension is built.
 *
 * Layout:
 *   - Fixed width (w-80) panel, full height, white background, left border.
 *   - Header: "Comments" label + close button.
 *   - Tab bar: [All comments] [For you] — plain buttons, not shadcn Tabs,
 *     to avoid adding a dependency for two buttons.
 *   - Body: empty state with a "+ Add comment" affordance.
 *
 * NOTE — Phase 2: replace the empty state with a list of CommentThread cards.
 * The comment data will come from a GET /api/contracts/[id]/comments endpoint.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";

interface CommentsPanelProps {
  onClose: () => void;
}

type Tab = "all" | "for-you";

export function CommentsPanel({ onClose }: CommentsPanelProps) {
  const [activeTab, setActiveTab] = useState<Tab>("all");

  return (
    <aside className="w-80 shrink-0 border-l border-border bg-background flex flex-col">
      {/* Header */}
      <div className="flex h-10 items-center justify-between border-b border-border px-4">
        <h2 className="text-sm font-semibold text-foreground">Comments</h2>
        <button
          onClick={onClose}
          aria-label="Close comments panel"
          className="rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
        >
          {/* ✕ close icon — inline SVG to avoid icon library dep */}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-border">
        <button
          onClick={() => setActiveTab("all")}
          className={[
            "flex-1 py-2 text-xs font-medium transition-colors",
            activeTab === "all"
              ? "border-b-2 border-primary text-primary"
              : "text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          All comments
        </button>
        <button
          onClick={() => setActiveTab("for-you")}
          className={[
            "flex-1 py-2 text-xs font-medium transition-colors",
            activeTab === "for-you"
              ? "border-b-2 border-primary text-primary"
              : "text-muted-foreground hover:text-foreground",
          ].join(" ")}
        >
          For you
        </button>
      </div>

      {/* Body — empty state (Phase 2 will replace with CommentThread list) */}
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">No comments yet.</p>
        <p className="text-xs text-muted-foreground">Start a discussion ↓</p>
        {/* Phase 2: clicking this will open the comment compose UI */}
        <Button
          variant="ghost"
          size="sm"
          className="text-primary hover:text-primary hover:bg-primary/5 mt-2"
          disabled
        >
          + Add comment
        </Button>
      </div>
    </aside>
  );
}
