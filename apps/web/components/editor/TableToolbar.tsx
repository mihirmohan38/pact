"use client";

/**
 * TableToolbar — a floating toolbar that appears when the cursor is inside a
 * table cell. Provides quick access to table-manipulation commands: add/delete
 * rows and columns, merge/split cells, toggle header row, and delete table.
 *
 * Positioning: anchored to the top of the active table's DOM element.
 * Visibility: shown only when `editor.isActive("table")` is true.
 *
 * Follows DESIGN.md: Inter font, `shadow-sm`, `border-border`, compact icon
 * buttons with tooltips, no heavy shadows or over-decorated cards.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  ArrowDownToLine,
  Columns2,
  Rows2,
  Combine,
  SplitSquareHorizontal,
  ToggleLeft,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";

// ── Types ───────────────────────────────────────────────────────────────────

interface TableToolbarProps {
  editor: Editor;
}

// ── ToolbarButton — reusable icon-only button with tooltip ──────────────────

function ToolbarButton({
  label,
  icon: Icon,
  onClick,
  disabled,
  destructive,
}: {
  label: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number }>;
  onClick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          disabled={disabled}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onClick();
          }}
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md transition-colors duration-100",
            "disabled:pointer-events-none disabled:opacity-30",
            destructive
              ? "text-muted-foreground hover:bg-[var(--color-coral-light)] hover:text-[var(--color-coral)]"
              : "text-muted-foreground hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
          )}
        >
          <Icon size={15} strokeWidth={2} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={4}>
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

// ── Separator ───────────────────────────────────────────────────────────────

function ToolbarSeparator() {
  return <div className="mx-0.5 h-4 w-px bg-border" />;
}

// ── TableToolbar ────────────────────────────────────────────────────────────

export function TableToolbar({ editor }: TableToolbarProps) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const [isActive, setIsActive] = useState(false);

  // ── Recalculate position on every selection/transaction change ──────────
  const updatePosition = useCallback(() => {
    const active = editor.isActive("table");
    setIsActive(active);

    if (!active) {
      setPosition(null);
      return;
    }

    // Walk up from the current DOM selection to find the <table> element.
    const { $anchor } = editor.state.selection;
    const pos = $anchor.pos;
    const domAtPos = editor.view.domAtPos(pos);
    let node: Node | null = domAtPos.node;

    // domAtPos can return a text node — walk up to find the element.
    if (node.nodeType === Node.TEXT_NODE) {
      node = node.parentElement;
    }

    let tableEl: HTMLElement | null = null;
    let current: HTMLElement | null = node as HTMLElement | null;
    while (current) {
      if (current.tagName === "TABLE") {
        tableEl = current;
        break;
      }
      current = current.parentElement;
    }

    if (!tableEl) {
      setPosition(null);
      return;
    }

    // Find the scrollable editor canvas container.
    const canvasEl = tableEl.closest(".editor-canvas");
    if (!canvasEl) {
      setPosition(null);
      return;
    }

    const tableRect = tableEl.getBoundingClientRect();
    const canvasRect = canvasEl.getBoundingClientRect();

    // Position toolbar above the table, centered horizontally relative to the canvas.
    const toolbarWidth = toolbarRef.current?.offsetWidth ?? 360;
    const tableCenterX = tableRect.left + tableRect.width / 2 - canvasRect.left;
    let left = tableCenterX - toolbarWidth / 2;

    // Clamp to canvas bounds.
    left = Math.max(8, Math.min(left, canvasRect.width - toolbarWidth - 8));

    setPosition({
      top: tableRect.top - canvasRect.top + canvasEl.scrollTop - 40,
      left,
    });
  }, [editor]);

  useEffect(() => {
    // Listen to editor transactions for cursor position changes.
    const handler = () => updatePosition();
    editor.on("selectionUpdate", handler);
    editor.on("update", handler);

    // Also listen to scroll on the editor canvas to reposition.
    const canvasEl = document.querySelector(".editor-canvas");
    if (canvasEl) {
      canvasEl.addEventListener("scroll", handler, { passive: true });
    }

    // Initial check.
    updatePosition();

    return () => {
      editor.off("selectionUpdate", handler);
      editor.off("update", handler);
      if (canvasEl) {
        canvasEl.removeEventListener("scroll", handler);
      }
    };
  }, [editor, updatePosition]);

  if (!isActive || !position) return null;

  return (
    <div
      ref={toolbarRef}
      className="absolute z-20 flex items-center gap-0.5 rounded-lg border border-border bg-white px-1 py-0.5 shadow-[0_1px_3px_rgba(120,100,80,0.08)] font-sans"
      style={{
        top: position.top,
        left: position.left,
      }}
    >
      {/* ── Add column/row ──────────────────────────────────────────────── */}
      <ToolbarButton
        label="Add column before"
        icon={ArrowLeftToLine}
        onClick={() => editor.chain().focus().addColumnBefore().run()}
      />
      <ToolbarButton
        label="Add column after"
        icon={ArrowRightToLine}
        onClick={() => editor.chain().focus().addColumnAfter().run()}
      />
      <ToolbarButton
        label="Add row above"
        icon={ArrowUpToLine}
        onClick={() => editor.chain().focus().addRowBefore().run()}
      />
      <ToolbarButton
        label="Add row below"
        icon={ArrowDownToLine}
        onClick={() => editor.chain().focus().addRowAfter().run()}
      />

      <ToolbarSeparator />

      {/* ── Delete column/row ───────────────────────────────────────────── */}
      <ToolbarButton
        label="Delete column"
        icon={Columns2}
        onClick={() => editor.chain().focus().deleteColumn().run()}
      />
      <ToolbarButton
        label="Delete row"
        icon={Rows2}
        onClick={() => editor.chain().focus().deleteRow().run()}
      />

      <ToolbarSeparator />

      {/* ── Merge / Split ───────────────────────────────────────────────── */}
      <ToolbarButton
        label="Merge cells"
        icon={Combine}
        onClick={() => editor.chain().focus().mergeCells().run()}
        disabled={!editor.can().mergeCells()}
      />
      <ToolbarButton
        label="Split cell"
        icon={SplitSquareHorizontal}
        onClick={() => editor.chain().focus().splitCell().run()}
        disabled={!editor.can().splitCell()}
      />

      <ToolbarSeparator />

      {/* ── Structural ──────────────────────────────────────────────────── */}
      <ToolbarButton
        label="Toggle header row"
        icon={ToggleLeft}
        onClick={() => editor.chain().focus().toggleHeaderRow().run()}
      />
      <ToolbarButton
        label="Delete table"
        icon={Trash2}
        onClick={() => editor.chain().focus().deleteTable().run()}
        destructive
      />
    </div>
  );
}
