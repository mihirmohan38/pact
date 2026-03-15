"use client";

/**
 * SimplifyPopover — floating card showing a plain English translation
 * of the user's selected text.
 *
 * Appears when the user clicks the Simplify button in FloatingContextBar.
 * Positioned absolutely within the editor canvas, anchored near the
 * selection (same positioning strategy as FloatingContextBar).
 *
 * States:
 *   - Loading: streams text word-by-word from Haiku
 *   - Success: full translation with copy button
 *   - Error: error message with dismiss
 *
 * DESIGN.md compliance:
 *   - bg-white card with border-border, shadow-sm, rounded-xl
 *   - Inter (font-sans) for all text
 *   - text-foreground for primary, text-muted-foreground for secondary
 *   - No decorative elements, no colored backgrounds
 */

import { useEffect, useRef, useCallback, useState } from "react";
import { X, Copy, Check } from "lucide-react";
import { TranslateIcon } from "./TranslateIcon";
import type { SimplifyStatus } from "./hooks/useSimplify";
import type { TranslationResult } from "@/lib/ai/schemas";

interface SimplifyPopoverProps {
  /** Top position in canvas-relative pixels */
  top: number;
  /** Left position in canvas-relative pixels */
  left: number;
  /** Current simplify status */
  status: SimplifyStatus;
  /** Partial streamed text (shown during loading) */
  streamedText: string;
  /** Final parsed result (shown on success) */
  result: TranslationResult | null;
  /** Error message */
  error: string | null;
  /** Whether result came from cache */
  cached: boolean;
  /** Close the popover */
  onClose: () => void;
}

export function SimplifyPopover({
  top,
  left,
  status,
  streamedText,
  result,
  error,
  onClose,
}: SimplifyPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState(false);

  // Close on click outside.
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    }

    // Delay adding the listener to prevent the triggering click from
    // immediately closing the popover.
    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
    }, 10);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [onClose]);

  // Close on Escape.
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  const handleCopy = useCallback(async () => {
    if (!result) return;
    const textToCopy = `${result.plainEnglish}\n\n${result.keyImplication}`;
    await navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [result]);

  // Display text — show streaming text during loading, full result on success.
  const displayPlainEnglish =
    status === "success" && result
      ? result.plainEnglish
      : streamedText || null;

  const displayImplication =
    status === "success" && result ? result.keyImplication : null;

  return (
    <div
      ref={containerRef}
      className="fixed z-50 w-[340px] rounded-xl border border-border bg-white p-4 shadow-[0_1px_3px_rgba(120,100,80,0.08)]"
      style={{
        top: `${top}px`,
        left: `${left}px`,
        transform: "translateY(-50%)",
      }}
    >
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <TranslateIcon size={14} className="text-muted-foreground" />
          <span className="text-sm font-medium text-foreground">
            Plain English
          </span>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-gray-100 hover:text-foreground"
        >
          <X size={14} />
        </button>
      </div>

      {/* Content */}
      {status === "error" && error ? (
        <p className="text-sm text-[var(--color-coral)]">{error}</p>
      ) : (
        <>
          {/* Loading skeleton — shown when no text has streamed yet */}
          {status === "loading" && !streamedText && (
            <div className="space-y-2">
              <div className="h-3 w-full animate-pulse rounded bg-gray-100" />
              <div className="h-3 w-4/5 animate-pulse rounded bg-gray-100" />
              <div className="h-3 w-3/5 animate-pulse rounded bg-gray-100" />
            </div>
          )}

          {/* Streamed / final plain English */}
          {displayPlainEnglish && (
            <p className="text-sm leading-relaxed text-foreground">
              {displayPlainEnglish}
            </p>
          )}

          {/* Key implication — only shown on success */}
          {displayImplication && (
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              {displayImplication}
            </p>
          )}
        </>
      )}

      {/* Footer */}
      <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
        {/* Copy button — only on success */}
        {status === "success" && result ? (
          <button
            onClick={handleCopy}
            className="flex items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
          >
            {copied ? (
              <>
                <Check size={12} className="text-green-600" />
                <span className="text-green-600">Copied</span>
              </>
            ) : (
              <>
                <Copy size={12} />
                <span>Copy</span>
              </>
            )}
          </button>
        ) : (
          <span />
        )}

        {/* Attribution */}
        <span className="text-[11px] text-[var(--text-quaternary)]">
          AI-generated &middot; may not be exact
        </span>
      </div>
    </div>
  );
}
