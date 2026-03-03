"use client";

/**
 * ContractEditor — the main Tiptap + Hocuspocus editor component.
 *
 * Responsibilities:
 *   - Initialises a HocuspocusProvider for real-time sync (WebSocket).
 *   - Creates a Tiptap editor backed by the Yjs document from the provider.
 *   - Renders the full editor chrome: header, menu bar, toolbar, find/replace
 *     bar, ruler, document canvas, and comments panel.
 *   - Owns the export handler so it can be triggered from both the toolbar
 *     and the File menu → Download item.
 *   - Handles import (setContent from JSON) and token refresh on reconnect.
 *
 * Layout (top to bottom):
 *   1. Header (h-14)      — Pact logo › title · Comments toggle · Editing mode · status dot
 *   2. Menu bar           — File / Edit / View / Insert / Format
 *   3. Toolbar            — formatting controls
 *   4. Find & Replace bar — conditional, toggled by Edit → Find & replace
 *   5. Ruler              — conditional, toggled by View → Show ruler
 *   6. Main content row   — canvas (flex-1) + comments panel (conditional)
 *
 * Server-rendered shell: the parent Server Component generates the collab token
 * and passes it as a prop — no client-side fetch needed on initial load.
 *
 * Token refresh: When the WebSocket disconnects (e.g. laptop sleep), the
 * Hocuspocus provider calls `onAuthenticationFailed`. We fetch a fresh token
 * from GET /api/auth/collab-token and reconnect.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Collaboration from "@tiptap/extension-collaboration";
import Placeholder from "@tiptap/extension-placeholder";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import { TextStyle } from "@tiptap/extension-text-style";
import Color from "@tiptap/extension-color";
import Highlight from "@tiptap/extension-highlight";
import { Link as TiptapLink } from "@tiptap/extension-link";
import type { JSONContent } from "@tiptap/react";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import Link from "next/link";
import { EditorToolbar } from "./EditorToolbar";
import { EditorMenuBar } from "./EditorMenuBar";
import { EditorRuler } from "./EditorRuler";
import { CommentsPanel } from "./CommentsPanel";
import { FindReplaceBar } from "./FindReplaceBar";
import { InlineTitleEditor } from "./InlineTitleEditor";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

interface ContractEditorProps {
  contractId: string;
  collabToken: string;
  collabUrl: string;
  initialTitle: string;
  /** The org ID of the contract, needed for File → Make a copy */
  orgId: string;
}

// ─── Token refresh helper ─────────────────────────────────────────────────────

async function fetchFreshToken(contractId: string): Promise<string | null> {
  try {
    const res = await fetch(
      `/api/auth/collab-token?contractId=${encodeURIComponent(contractId)}`
    );
    if (!res.ok) return null;
    const body = await res.json();
    return body.token ?? null;
  } catch {
    return null;
  }
}

// ─── Loading skeleton ─────────────────────────────────────────────────────────

function EditorSkeleton() {
  return (
    <div className="editor-canvas" aria-label="Loading editor…">
      <div className="editor-surface animate-pulse">
        <div className="h-8 bg-gray-100 rounded mb-4 w-1/3" />
        <div className="h-4 bg-gray-100 rounded mb-2 w-full" />
        <div className="h-4 bg-gray-100 rounded mb-2 w-5/6" />
        <div className="h-4 bg-gray-100 rounded mb-2 w-4/5" />
        <div className="h-4 bg-gray-100 rounded mb-2 w-full" />
        <div className="h-4 bg-gray-100 rounded w-2/3" />
      </div>
    </div>
  );
}

// ─── Error state ──────────────────────────────────────────────────────────────

function EditorError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="editor-canvas flex items-center justify-center">
      <div className="text-center">
        <p className="text-sm font-medium text-foreground mb-1">
          Failed to connect to the collaboration server
        </p>
        <p className="text-sm text-muted-foreground mb-4">
          Your changes are not being saved. Check your connection and try again.
        </p>
        <button
          onClick={onRetry}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          Retry
        </button>
      </div>
    </div>
  );
}

// ─── ContractEditor ───────────────────────────────────────────────────────────

export function ContractEditor({
  contractId,
  collabToken,
  collabUrl,
  initialTitle,
  orgId,
}: ContractEditorProps) {
  // ── Connection state ──────────────────────────────────────────────────────

  const [status, setStatus] = useState<"connecting" | "connected" | "error">(
    "connecting"
  );

  // ── UI chrome state ───────────────────────────────────────────────────────

  const [showComments, setShowComments] = useState(false);
  const [showRuler, setShowRuler] = useState(true);
  const [showFindReplace, setShowFindReplace] = useState(false);

  // ── Provider refs ─────────────────────────────────────────────────────────

  // Stable Yjs doc and provider refs so we can clean up on unmount.
  const ydocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const tokenRef = useRef<string>(collabToken);

  // We keep track of retry count so we can show the error state if the server
  // is genuinely unreachable (not just a transient disconnect).
  const retryCountRef = useRef(0);

  const initProvider = useCallback(() => {
    // Clean up any existing provider before creating a new one.
    providerRef.current?.destroy();
    ydocRef.current = new Y.Doc();

    const provider = new HocuspocusProvider({
      url: collabUrl,
      name: contractId,
      document: ydocRef.current,
      token: tokenRef.current,

      onStatus({ status: s }) {
        if (s === "connected") {
          setStatus("connected");
          retryCountRef.current = 0;
        } else if (s === "connecting") {
          setStatus("connecting");
        }
      },

      onAuthenticationFailed() {
        // Token expired — fetch a fresh one and reconnect.
        fetchFreshToken(contractId).then((freshToken) => {
          if (freshToken) {
            tokenRef.current = freshToken;
            provider.disconnect();
            provider.connect();
          } else {
            setStatus("error");
          }
        });
      },

      onClose() {
        retryCountRef.current += 1;
        // After 3 failed connection attempts, show the error state.
        if (retryCountRef.current >= 3) {
          setStatus("error");
        }
      },
    });

    providerRef.current = provider;
    return provider;
  }, [collabUrl, contractId]);

  // Initialise on mount.
  useEffect(() => {
    initProvider();
    return () => {
      providerRef.current?.destroy();
      ydocRef.current?.destroy();
    };
    // initProvider is stable (useCallback with no deps that change)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Editor setup ────────────────────────────────────────────────────────

  const editor = useEditor(
    {
      // Required in Next.js: prevents Tiptap from rendering during SSR, which
      // would produce HTML that doesn't match the client hydration output.
      immediatelyRender: false,
      extensions: [
        StarterKit.configure({
          // Disable Tiptap's built-in undo/redo — Yjs/Hocuspocus manages this
          // via the Collaboration extension's own history stack, which is
          // CRDT-aware and safe for concurrent edits.
          // NOTE: Tiptap v3 renamed `history` to `undoRedo`.
          undoRedo: false,
        }),
        // Binds Tiptap's document to the shared Yjs document.
        Collaboration.configure({
          document: ydocRef.current ?? new Y.Doc(),
        }),
        Placeholder.configure({
          placeholder: "Start writing your contract…",
        }),
        // ── Phase 1 additions ─────────────────────────────────────────────
        Underline,
        TextAlign.configure({ types: ["heading", "paragraph"] }),
        // TextStyle is a peer dep required by Color — provides the <span style>
        // wrapper that Color and Highlight write into.
        TextStyle,
        Color,
        Highlight.configure({ multicolor: true }),
        TiptapLink.configure({
          // Don't open links on click in the editor — the user is editing, not
          // navigating. They can Ctrl+click or use the link popover to visit.
          openOnClick: false,
          // Automatically detect links typed or pasted in plain text.
          autolink: true,
        }),
      ],
      editorProps: {
        attributes: {
          class: "editor-content outline-none min-h-[500px]",
          "aria-label": "Contract editor",
          "aria-multiline": "true",
        },
      },
    },
    // Re-create the editor if the Yjs doc changes (retry scenario).
    [ydocRef.current]
  );

  // ── Import handler ──────────────────────────────────────────────────────

  const handleImport = useCallback(
    (json: JSONContent) => {
      if (!editor) return;
      // setContent replaces the entire document and triggers Yjs/Hocuspocus
      // to sync the new state to all connected clients (just this user in Phase 1).
      editor.commands.setContent(json);
    },
    [editor]
  );

  // ── Export handler ──────────────────────────────────────────────────────
  // Lives here (not in the toolbar) so it can be called from the File menu.

  const handleExport = useCallback(async () => {
    if (!editor) return;
    const html = editor.getHTML();

    // html-docx-js-typescript is browser-only — loaded lazily to avoid SSR.
    const htmlDocx = await import("html-docx-js-typescript");

    // asBlob returns a Blob (in browser) or Buffer (in Node) depending on context.
    // We're always in a browser here (client component), so we cast to Blob.
    const blobOrBuffer = await htmlDocx.asBlob(
      `<!DOCTYPE html><html><body>${html}</body></html>`,
      { orientation: "portrait" }
    );
    const blob = blobOrBuffer as unknown as Blob;

    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `contract-${contractId}.docx`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
  }, [editor, contractId]);

  // ── Retry handler ───────────────────────────────────────────────────────

  const handleRetry = useCallback(() => {
    setStatus("connecting");
    retryCountRef.current = 0;
    initProvider();
  }, [initProvider]);

  // ── Render ──────────────────────────────────────────────────────────────

  if (status === "error") {
    return <EditorError onRetry={handleRetry} />;
  }

  return (
    <TooltipProvider>
      <div className="flex flex-col min-h-screen bg-white">

        {/* ── 1. Header ─────────────────────────────────────────────────── */}
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border bg-white px-5">
          {/* Left: logo + breadcrumb + inline title */}
          <div className="flex items-center gap-5">
            <Link
              href="/dashboard"
              className="font-serif text-lg font-semibold italic text-primary shrink-0"
            >
              Pact
            </Link>
            <span className="text-border select-none shrink-0">›</span>
            <InlineTitleEditor
              contractId={contractId}
              initialTitle={initialTitle}
            />
          </div>

          {/* Right: chrome buttons + status dot */}
          <div className="flex items-center gap-5">
            {/* Comments toggle — pill with border outline, active = green tint */}
            <button
              onClick={() => setShowComments((v) => !v)}
              aria-pressed={showComments}
              className={cn(
                "inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm",
                "border border-border transition-colors duration-100",
                showComments
                  ? "bg-[var(--toolbar-btn-active)] text-primary border-primary/30"
                  : "hover:bg-[var(--toolbar-btn-hover)]",
              )}
            >
              {/* Inline comment icon — avoids icon library dep */}
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
              </svg>
              Comments
            </button>

            {/* Editing mode chip — static for now (Suggesting/Viewing are backlog) */}
            <span
              aria-label="Editing mode"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-sm bg-[var(--toolbar-btn-hover)] border border-border/50 text-foreground/70 select-none"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
              </svg>
              Editing
              <svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor">
                <path d="M7 10l5 5 5-5z" />
              </svg>
            </span>

            {/* Connection status dot + label */}
            <div className="flex items-center gap-1">
              <span
                className={`h-2 w-2 rounded-full ${
                  status === "connected"
                    ? "bg-primary"
                    : "bg-amber-400 animate-pulse"
                }`}
                aria-hidden
              />
              <span className="text-xs text-muted-foreground">
                {status === "connected" ? "Saved" : "Connecting…"}
              </span>
            </div>
          </div>
        </header>

        {/* ── 2. Menu bar ───────────────────────────────────────────────── */}
        <EditorMenuBar
          editor={editor}
          contractId={contractId}
          contractTitle={initialTitle}
          orgId={orgId}
          showRuler={showRuler}
          showComments={showComments}
          onToggleRuler={() => setShowRuler((v) => !v)}
          onToggleComments={() => setShowComments((v) => !v)}
          onToggleFindReplace={() => setShowFindReplace((v) => !v)}
          onExport={handleExport}
        />

        {/* ── 3. Toolbar ────────────────────────────────────────────────── */}
        <EditorToolbar
          editor={editor}
          contractId={contractId}
          onImport={handleImport}
          onExport={handleExport}
        />

        {/* ── 4. Find & Replace bar (conditional) ──────────────────────── */}
        {showFindReplace && (
          <FindReplaceBar
            editor={editor}
            onClose={() => setShowFindReplace(false)}
          />
        )}

        {/* ── 5. Ruler (conditional) ───────────────────────────────────── */}
        {showRuler && <EditorRuler />}

        {/* ── 6. Main content: canvas + optional comments panel ─────────── */}
        <div className="flex flex-1 overflow-hidden">
          <div className="editor-canvas flex-1 overflow-y-auto">
            {status === "connecting" && !editor ? (
              <EditorSkeleton />
            ) : (
              <div className="editor-surface">
                <EditorContent editor={editor} />
              </div>
            )}
          </div>

          {showComments && (
            <CommentsPanel onClose={() => setShowComments(false)} />
          )}
        </div>

      </div>
    </TooltipProvider>
  );
}
