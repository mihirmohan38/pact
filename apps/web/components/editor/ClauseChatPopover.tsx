"use client";

/**
 * ClauseChatPopover — floating multi-turn chat about a selected clause.
 *
 * Appears when the user clicks "Grill this clause" in FloatingContextBar.
 * Positioned fixed near the selection (same strategy as SimplifyPopover).
 *
 * DESIGN.md compliance:
 *   - bg-white card with border-border, shadow-sm, rounded-xl
 *   - Inter (font-sans) for all text
 *   - text-foreground primary, text-muted-foreground secondary
 *   - text-[var(--text-quaternary)] for hints/timestamps only
 *   - No green tint backgrounds, no opacity soup
 */

import { useEffect, useRef, useCallback, useState } from "react";
import { X, Copy, Check, Send, RotateCcw, MessageSquareText } from "lucide-react";
import type { ChatMessage, ClauseChatStatus } from "./hooks/useClauseChat";

// ─── Empty-State Prompt ─────────────────────────────────────────────────────

const EMPTY_STATE_PROMPT = "Go ahead, ask the hard questions.";

// ─── Lightweight Markdown Renderer ──────────────────────────────────────────
//
// Handles the subset of markdown that Haiku actually produces in chat:
//   - **bold** text
//   - Numbered lists (1. 2. 3.)
//   - Bullet lists (- item)
//   - Line breaks / paragraphs
//
// No heavy dependency — just targeted regex for a chat popover.

function renderMarkdown(text: string): React.ReactNode[] {
  const paragraphs = text.split(/\n\n+/);
  const nodes: React.ReactNode[] = [];

  paragraphs.forEach((paragraph, pIdx) => {
    const trimmed = paragraph.trim();
    if (!trimmed) return;

    // Check if this paragraph is a list (numbered or bulleted).
    const lines = trimmed.split("\n");
    const isNumberedList = lines.every(
      (l) => /^\d+[\.\)]\s/.test(l.trim()) || !l.trim(),
    );
    const isBulletList = lines.every(
      (l) => /^[-*]\s/.test(l.trim()) || !l.trim(),
    );

    if (isNumberedList && lines.some((l) => /^\d+[\.\)]\s/.test(l.trim()))) {
      nodes.push(
        <ol key={pIdx} className="my-1.5 list-decimal space-y-1 pl-5 text-sm leading-relaxed text-foreground">
          {lines
            .filter((l) => l.trim())
            .map((line, i) => (
              <li key={i}>{renderInline(line.replace(/^\d+[\.\)]\s/, ""))}</li>
            ))}
        </ol>,
      );
    } else if (isBulletList && lines.some((l) => /^[-*]\s/.test(l.trim()))) {
      nodes.push(
        <ul key={pIdx} className="my-1.5 list-disc space-y-1 pl-5 text-sm leading-relaxed text-foreground">
          {lines
            .filter((l) => l.trim())
            .map((line, i) => (
              <li key={i}>{renderInline(line.replace(/^[-*]\s/, ""))}</li>
            ))}
        </ul>,
      );
    } else {
      // Regular paragraph — handle line breaks within.
      const inlineLines = trimmed.split("\n");
      nodes.push(
        <p key={pIdx} className="my-1.5 text-sm leading-relaxed text-foreground first:mt-0 last:mb-0">
          {inlineLines.map((line, i) => (
            <span key={i}>
              {i > 0 && <br />}
              {renderInline(line)}
            </span>
          ))}
        </p>,
      );
    }
  });

  return nodes;
}

/** Parse inline markdown: **bold** */
function renderInline(text: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const regex = /\*\*(.+?)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <strong key={match.index} className="font-semibold">
        {match[1]}
      </strong>,
    );
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length > 0 ? parts : [text];
}

// ─── Component ──────────────────────────────────────────────────────────────

interface ClauseChatPopoverProps {
  top: number;
  left: number;
  selectedText: string;
  messages: ChatMessage[];
  status: ClauseChatStatus;
  streamingText: string;
  error: string | null;
  onSendMessage: (text: string) => void;
  onClose: () => void;
}

export function ClauseChatPopover({
  top,
  left,
  selectedText,
  messages,
  status,
  streamingText,
  error,
  onSendMessage,
  onClose,
}: ClauseChatPopoverProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [inputValue, setInputValue] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);


  // Close on click outside (10ms delay to prevent triggering click from closing).
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        onClose();
      }
    }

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

  // Auto-scroll to bottom on new messages or streaming text.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  // Focus textarea on mount.
  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  const handleCopy = useCallback(async (messageId: string, content: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(messageId);
    setTimeout(() => setCopiedId(null), 2000);
  }, []);

  const handleSend = useCallback(() => {
    const trimmed = inputValue.trim();
    if (!trimmed || status === "loading") return;
    onSendMessage(trimmed);
    setInputValue("");
  }, [inputValue, status, onSendMessage]);

  const handleRetry = useCallback(() => {
    // Find last user message and retry it.
    const lastUserMessage = [...messages].reverse().find((m) => m.role === "user");
    if (lastUserMessage) {
      onSendMessage(lastUserMessage.content);
    }
  }, [messages, onSendMessage]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  return (
    <div
      ref={containerRef}
      className="fixed z-50 flex w-[380px] flex-col rounded-xl border border-border bg-white shadow-[0_1px_3px_rgba(120,100,80,0.08)]"
      style={{
        top: `${top}px`,
        left: `${left}px`,
        transform: "translateY(-50%)",
        maxHeight: "720px",
      }}
      onMouseDown={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-1.5">
          <MessageSquareText size={14} className="text-muted-foreground" />
          <span className="text-sm font-medium text-foreground">
            Ask AI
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

      {/* Messages area */}
      <div className="flex-1 overflow-y-auto px-4 py-3" style={{ minHeight: "160px", maxHeight: "520px" }}>
        {messages.length === 0 && status !== "loading" && !error && (
          <p className="text-center text-sm text-muted-foreground">
            {EMPTY_STATE_PROMPT}
          </p>
        )}

        {messages.map((message) => (
          <div key={message.id} className="mb-3 last:mb-0">
            {message.role === "user" ? (
              <div className="flex justify-end">
                <div className="max-w-[85%] rounded-lg bg-gray-100 px-3 py-2">
                  <p className="whitespace-pre-wrap text-sm text-foreground">
                    {message.content}
                  </p>
                </div>
              </div>
            ) : (
              <div className="group">
                <div>{renderMarkdown(message.content)}</div>
                <button
                  onClick={() => handleCopy(message.id, message.content)}
                  className="mt-1 flex items-center gap-1 text-xs text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100"
                >
                  {copiedId === message.id ? (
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
              </div>
            )}
          </div>
        ))}

        {/* Streaming text — render with markdown as it arrives */}
        {status === "loading" && streamingText && (
          <div className="mb-3">
            <div>
              {renderMarkdown(streamingText)}
            </div>
            <span className="ml-0.5 inline-block h-3 w-0.5 animate-pulse bg-foreground" />
          </div>
        )}

        {/* Loading skeleton — no text streamed yet */}
        {status === "loading" && !streamingText && (
          <div className="mb-3 space-y-2">
            <div className="h-3 w-full animate-pulse rounded bg-gray-100" />
            <div className="h-3 w-4/5 animate-pulse rounded bg-gray-100" />
            <div className="h-3 w-3/5 animate-pulse rounded bg-gray-100" />
          </div>
        )}

        {/* Error */}
        {status === "error" && error && (
          <div className="mb-3 flex items-center gap-2">
            <p className="flex-1 text-sm text-[var(--color-coral)]">{error}</p>
            <button
              onClick={handleRetry}
              className="flex items-center gap-1 rounded-md px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-gray-100 hover:text-foreground"
            >
              <RotateCcw size={12} />
              Retry
            </button>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div className="border-t border-border px-4 py-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="What's the catch here?"
            disabled={status === "loading"}
            rows={1}
            className="flex-1 resize-none rounded-md border border-border bg-white px-3 py-2 text-sm text-foreground placeholder:text-[var(--text-quaternary)] focus:border-primary focus:outline-none disabled:opacity-50"
          />
          <button
            onClick={handleSend}
            disabled={!inputValue.trim() || status === "loading"}
            aria-label="Send message"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-primary text-white transition-colors hover:bg-primary/90 disabled:opacity-30 disabled:cursor-not-allowed"
          >
            <Send size={14} />
          </button>
        </div>
        <p className="mt-2 text-[11px] text-[var(--text-quaternary)]">
          AI-generated &middot; not legal advice
        </p>
      </div>
    </div>
  );
}
