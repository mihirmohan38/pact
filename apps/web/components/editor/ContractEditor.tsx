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
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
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
import { Clock, MessageSquare, Lock, Star } from "lucide-react";
import { EditorToolbar } from "./EditorToolbar";
import { EditorMenuBar } from "./EditorMenuBar";
import { EditorRuler } from "./EditorRuler";
import { CommentsPanel } from "./CommentsPanel";
import { FindReplaceBar } from "./FindReplaceBar";
import { InlineTitleEditor } from "./InlineTitleEditor";
import { Page, PagedDocument } from "./extensions/Page";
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

/**
 * EditorSkeleton — contract-shaped pulse skeleton shown while the
 * Hocuspocus provider is connecting. Uses design tokens (bg-muted)
 * instead of raw Tailwind grays, and mirrors the structure of a real
 * contract (doc header → clause title → clause body × 3).
 */
function EditorSkeleton() {
  return (
    <div className="editor-canvas" aria-label="Loading editor…">
      <div className="editor-page" style={{ padding: "96px 72px" }}>
        <div className="animate-pulse">
          {/* Document header — mimics "§ Party · Date" metadata row */}
          <div className="mb-8 border-b border-border pb-6">
            <div className="mb-2 h-3 w-52 rounded bg-muted" />
            <div className="h-2.5 w-36 rounded bg-muted/60" />
          </div>

          {/* Clause 1 */}
          <div className="mb-6 space-y-2">
            <div className="mb-3 h-3.5 w-44 rounded bg-muted" />
            <div className="h-2.5 w-full rounded bg-muted/60" />
            <div className="h-2.5 w-5/6 rounded bg-muted/60" />
            <div className="h-2.5 w-4/5 rounded bg-muted/60" />
          </div>

          {/* Clause 2 */}
          <div className="mb-6 space-y-2">
            <div className="mb-3 h-3.5 w-48 rounded bg-muted" />
            <div className="h-2.5 w-full rounded bg-muted/60" />
            <div className="h-2.5 w-11/12 rounded bg-muted/60" />
            <div className="h-2.5 w-3/4 rounded bg-muted/60" />
            <div className="h-2.5 w-5/6 rounded bg-muted/60" />
          </div>

          {/* Clause 3 */}
          <div className="space-y-2">
            <div className="mb-3 h-3.5 w-40 rounded bg-muted" />
            <div className="h-2.5 w-full rounded bg-muted/60" />
            <div className="h-2.5 w-4/5 rounded bg-muted/60" />
            <div className="h-2.5 w-2/3 rounded bg-muted/60" />
          </div>
        </div>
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
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-all hover:bg-primary/90 active:scale-[0.98]"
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
          // Disable StarterKit's built-in Document node (content: "block+").
          // We replace it with PagedDocument below (content: "page+") so the
          // schema enforces doc → page+ at the ProseMirror level.
          document: false,
        }),
        // Custom Document: doc → page+ (replaces StarterKit's doc → block+).
        // Must come before Collaboration so the schema is set up correctly
        // before Yjs tries to load saved content.
        PagedDocument,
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
        // Structural page node — replaces the flat pageBreak atom approach.
        // Each page is a fixed-height NodeView; the built-in pagination plugin
        // automatically moves overflowing blocks to the next page.
        Page,
      ],
      editorProps: {
        attributes: {
          class: "editor-content outline-none",
          "aria-label": "Contract editor",
          "aria-multiline": "true",
        },
      },

      onCreate({ editor: ed }) {
        // ── Migration: wrap legacy flat content in a page node ─────────────
        // If the document's first child is not a `page` node (e.g., a contract
        // created before the NodeView-per-page schema), wrap all content in a
        // single page. The pagination plugin will split it across pages on the
        // first render cycle.
        const firstChild = ed.state.doc.firstChild;
        if (firstChild && firstChild.type.name !== "page") {
          const { schema, doc } = ed.state;
          const pageType = schema.nodes["page"];
          if (pageType) {
            const allBlocks: ProseMirrorNode[] = [];
            doc.forEach((node) => allBlocks.push(node));
            const wrappedPage = pageType.create({}, allBlocks);
            ed.commands.setContent(
              { type: "doc", content: [wrappedPage.toJSON()] }
            );
          }
        }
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
    const rawHtml = editor.getHTML();

    // Strip the <div data-type="page"> NodeView wrappers. The inner content
    // (the actual block nodes) is what html-docx-js needs. Word handles its
    // own page breaks based on the paper size setting we pass in orientation.
    const html = rawHtml.replace(
      /<div[^>]*data-type="page"[^>]*><div[^>]*class="editor-page-content"[^>]*>([\s\S]*?)<\/div><\/div>/g,
      "$1"
    );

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
      <div className="flex flex-col h-screen overflow-hidden bg-white">

        {/* ── Sticky chrome: header + menu bar + toolbar + optional bars ──────
         *   Wrapped in a single sticky div so ALL three rows stay visible
         *   as the user scrolls the document canvas below.
         *   z-30 sits above the editor canvas (z-0) and link popovers (z-10).
         * ─────────────────────────────────────────────────────────────────── */}
        <div className="sticky top-0 z-30 flex-none bg-white">

        {/* ── 1. Header (Google Docs-style title bar) ───────────────────────── */}
        {/*
         * Layout mirrors Google Docs:
         *   Left  — logo icon (links to dashboard) + two-line title area
         *             Line 1: editable document title
         *             Line 2: star / bookmark + autosave status
         *   Right — icon circle buttons (history, comments) + Share pill + avatar
         *
         * The Editing mode chip has moved to the toolbar (far right) to match
         * Google Docs' placement. Status is now under the title, not on the right.
         */}
        <header className="flex h-[52px] shrink-0 items-center justify-between border-b border-border bg-white px-3">

          {/* Left: Pact icon + two-line title area */}
          <div className="flex min-w-0 items-center gap-1">
            {/* Pact logo — small icon button that links to dashboard */}
            <Link
              href="/dashboard"
              aria-label="Go to dashboard"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors hover:bg-[var(--toolbar-btn-hover)]"
            >
              <span className="font-serif text-xl font-semibold italic text-primary leading-none">P</span>
            </Link>

            {/* Two-line area: title on top, star + autosave below */}
            <div className="flex min-w-0 flex-col">
              <InlineTitleEditor
                contractId={contractId}
                initialTitle={initialTitle}
              />
              <div className="flex items-center gap-1.5 mt-0.5">
                {/* Star/bookmark — static placeholder (Phase 2: persist to DB) */}
                <button
                  aria-label="Star document"
                  className="leading-none text-muted-foreground/40 transition-colors hover:text-muted-foreground"
                >
                  <Star size={11} />
                </button>
                {/* Autosave status line — replaces the old right-side status dot */}
                <span className="text-[11px] leading-none text-muted-foreground/60">
                  {status === "connected" ? "All changes saved" : "Saving…"}
                </span>
              </div>
            </div>
          </div>

          {/* Right: icon circle buttons + Share pill + user avatar */}
          <div className="flex shrink-0 items-center gap-0.5">
            {/* Version history icon button — static (Phase 2: version history) */}
            {/* Bigger (h-10 w-10) for more visual breathing room */}
            <button
              aria-label="Version history"
              className="flex h-10 w-10 items-center justify-center rounded-full text-foreground/60 transition-colors hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground"
            >
              <Clock size={18} />
            </button>

            {/* Comments icon button — toggles the right panel */}
            {/* Bigger (h-10 w-10) and clearly padded to declutter the right side */}
            <button
              onClick={() => setShowComments((v) => !v)}
              aria-label="Toggle comments panel"
              aria-pressed={showComments}
              className={cn(
                "flex h-10 w-10 items-center justify-center rounded-full transition-colors",
                showComments
                  ? "bg-[var(--toolbar-btn-active)] text-primary"
                  : "text-foreground/60 hover:bg-[var(--toolbar-btn-hover)] hover:text-foreground",
              )}
            >
              <MessageSquare size={18} />
            </button>

            {/* Share — primary CTA pill (GDocs-style). Copies URL for now. */}
            {/* Phase 2: replace with a real sharing modal. */}
            <button
              onClick={async () => {
                const url = window.location.href;
                try {
                  await navigator.clipboard.writeText(url);
                  alert("Link copied to clipboard!");
                } catch {
                  window.prompt("Copy this link:", url);
                }
              }}
              className="ml-3 inline-flex shrink-0 items-center gap-2 rounded-lg bg-[var(--toolbar-btn-active)] px-4 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-[var(--toolbar-btn-hover)]"
            >
              <Lock size={13} strokeWidth={2.5} />
              Share
            </button>

            {/* User avatar — placeholder circle (Phase 2: wire in auth session) */}
            <div
              aria-label="User account"
              className="ml-2 flex h-8 w-8 shrink-0 select-none items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
            >
              U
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

        </div>{/* end sticky chrome wrapper */}

        {/* ── 6. Main content: canvas + optional comments panel ─────────── */}
        <div className="flex flex-1 overflow-hidden">
          <div className="editor-canvas flex-1 overflow-y-auto">
            {/* pb-[160px]: bottom space lives here (not on .editor-canvas) because
              * padding-bottom on an overflow:auto flex child is excluded from the
              * scroll height in Chrome — the user would never see the gap. */}
            <div className="pb-[160px]">
              {status === "connecting" && !editor ? (
                <EditorSkeleton />
              ) : (
                <EditorContent editor={editor} />
              )}
            </div>
          </div>

          {showComments && (
            <CommentsPanel onClose={() => setShowComments(false)} />
          )}
        </div>

      </div>
    </TooltipProvider>
  );
}
