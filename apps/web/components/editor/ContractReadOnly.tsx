"use client";

/**
 * ContractReadOnly — mobile-viewport read-only view for contract pages.
 *
 * Shown below md (< 768px) instead of the full Tiptap + Hocuspocus editor.
 * The full editor requires a WebSocket connection to the Hocuspocus collab server
 * and a desktop-sized viewport for comfortable editing, commenting, and redlining.
 *
 * Architecture note:
 *   Contract document content is stored as Yjs binary (bytea column in
 *   contract_documents) and served exclusively via the Hocuspocus WebSocket.
 *   There is no pre-baked ProseMirror JSON in the contracts table, so we cannot
 *   render the document content statically on mobile without connecting to the
 *   collab server.
 *
 *   Full mobile document rendering (Hocuspocus connect + generateHTML) is a
 *   future improvement. For Phase 5, this component renders a helpful notice.
 *
 * Design (per DESIGN.md):
 *   - bg-background (warm paper) as the page background.
 *   - Sticky amber banner — same palette and pattern as ExternalNoticeBanner.
 *   - Contract title rendered prominently with font-serif (Lora).
 *   - Simple, clean notice — no action buttons, no navigation chrome.
 *   - The notice uses max-w-sm to keep line lengths short on mobile.
 */

import { AlertCircle } from "lucide-react";

interface ContractReadOnlyProps {
  /** Title of the contract — displayed so the user knows which contract they're viewing. */
  contractTitle: string;
}

export function ContractReadOnly({ contractTitle }: ContractReadOnlyProps) {
  return (
    <div className="min-h-screen bg-background">
      {/* Sticky notice — amber = informational, not urgent */}
      <div
        role="status"
        aria-live="polite"
        className="sticky top-0 z-10 flex items-center gap-2 border-b border-amber-200 bg-[var(--color-gold-light)] px-4 py-3 text-sm text-amber-900"
      >
        <AlertCircle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
        <span>Open on a larger screen to view, comment or redline.</span>
      </div>

      {/* Content area */}
      <div className="flex min-h-[calc(100vh-49px)] flex-col items-center justify-center px-6 py-12">
        <div className="max-w-sm text-center">
          {/* Contract title */}
          <h1 className="mb-3 font-serif text-[28px] font-semibold leading-[1.2] tracking-[-0.01em] text-foreground">
            {contractTitle}
          </h1>

          {/* Body copy */}
          <p className="text-sm leading-relaxed text-muted-foreground">
            Pact&apos;s editor is optimised for desktop. Open this contract on a
            laptop or desktop computer to read, comment, and negotiate.
          </p>
        </div>
      </div>
    </div>
  );
}
