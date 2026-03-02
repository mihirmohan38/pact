"use client";

/**
 * ContractEditor — the main Tiptap + Hocuspocus editor component.
 *
 * Responsibilities:
 *   - Initialises a HocuspocusProvider for real-time sync (WebSocket).
 *   - Creates a Tiptap editor backed by the Yjs document from the provider.
 *   - Renders a nav header, the EditorToolbar, and the document surface.
 *   - Handles import (setContent from JSON) and token refresh on reconnect.
 *
 * Server-rendered shell: The parent Server Component generates the collab token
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
import type { JSONContent } from "@tiptap/react";
import { HocuspocusProvider } from "@hocuspocus/provider";
import * as Y from "yjs";
import Link from "next/link";
import { EditorToolbar } from "./EditorToolbar";
import { TooltipProvider } from "@/components/ui/tooltip";

interface ContractEditorProps {
  contractId: string;
  collabToken: string;
  collabUrl: string;
  initialTitle: string;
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
        <p className="text-sm font-medium text-gray-700 mb-1">
          Failed to connect to the collaboration server
        </p>
        <p className="text-sm text-gray-400 mb-4">
          Your changes are not being saved. Check your connection and try again.
        </p>
        <button
          onClick={onRetry}
          className="rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700"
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
}: ContractEditorProps) {
  const [status, setStatus] = useState<"connecting" | "connected" | "error">(
    "connecting"
  );

  // Stable Yjs doc and provider refs so we can clean up on unmount.
  const ydocRef = useRef<Y.Doc | null>(null);
  const providerRef = useRef<HocuspocusProvider | null>(null);
  const tokenRef = useRef<string>(collabToken);

  // ── Provider setup ─────────────────────────────────────────────────────────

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
            // Disconnect and reconnect with the fresh token.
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

  // ── Editor setup ───────────────────────────────────────────────────────────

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
        // The Collaboration extension uses the "default" fragment of the Yjs doc.
        Collaboration.configure({
          document: ydocRef.current ?? new Y.Doc(),
        }),
        Placeholder.configure({
          placeholder: "Start writing your contract…",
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

  // ── Import handler ─────────────────────────────────────────────────────────

  const handleImport = useCallback(
    (json: JSONContent) => {
      if (!editor) return;
      // setContent replaces the entire document and triggers Yjs/Hocuspocus
      // to sync the new state to all connected clients (just this user in Phase 1).
      editor.commands.setContent(json);
    },
    [editor]
  );

  // ── Retry handler ──────────────────────────────────────────────────────────

  const handleRetry = useCallback(() => {
    setStatus("connecting");
    retryCountRef.current = 0;
    initProvider();
  }, [initProvider]);

  // ── Render ─────────────────────────────────────────────────────────────────

  if (status === "error") {
    return <EditorError onRetry={handleRetry} />;
  }

  return (
    <TooltipProvider>
      <div className="flex flex-col min-h-screen bg-white">
        {/* Navigation header */}
        <header className="flex items-center gap-3 px-4 py-3 border-b border-[var(--border)] bg-white">
          <Link
            href="/dashboard"
            className="text-sm text-gray-500 hover:text-gray-900 transition-colors"
          >
            ← Contracts
          </Link>
          <span className="text-gray-300">/</span>
          <span className="text-sm font-medium text-gray-900 truncate max-w-xs">
            {initialTitle}
          </span>

          {/* Connection status indicator */}
          <div className="ml-auto flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                status === "connected" ? "bg-green-500" : "bg-amber-400 animate-pulse"
              }`}
              aria-hidden
            />
            <span className="text-xs text-gray-400">
              {status === "connected" ? "Saved" : "Connecting…"}
            </span>
          </div>
        </header>

        {/* Toolbar — shown once editor is ready */}
        <EditorToolbar
          editor={editor}
          contractId={contractId}
          onImport={handleImport}
        />

        {/* Document surface */}
        {status === "connecting" && !editor ? (
          <EditorSkeleton />
        ) : (
          <div className="editor-canvas flex-1">
            <div className="editor-surface">
              <EditorContent editor={editor} />
            </div>
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
