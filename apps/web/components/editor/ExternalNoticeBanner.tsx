"use client";

/**
 * ExternalNoticeBanner — dismissible notice shown to counterparty/external users.
 *
 * Renders below the editor toolbar when the current user is an external invitee
 * (isExternal = true from ContractAccessContext). Orients them as an external
 * collaborator without revealing the existence of internal-only content.
 *
 * Dismissal is persisted in localStorage using a per-contract key so the user
 * does not see the banner again after dismissing it on the same browser.
 *
 * Design (per DESIGN.md):
 *   - Amber palette for "informational but not urgent" messages.
 *   - No green backgrounds — amber is the correct semantic choice here.
 *   - Info icon leads, text follows, × dismiss button trails.
 *   - border border-border is the only card rule, but here we use amber border
 *     for semantic colour-coding (this is a legitimate use of a semantic colour).
 */

import { useState, useEffect } from "react";
import { Info, X } from "lucide-react";

interface ExternalNoticeBannerProps {
  contractId: string;
  orgName: string;
}

export function ExternalNoticeBanner({ contractId, orgName }: ExternalNoticeBannerProps) {
  const storageKey = `pact-external-notice-dismissed-${contractId}`;
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Only show if not previously dismissed in this browser.
    // localStorage access is deferred to useEffect to avoid SSR mismatch.
    const dismissed = localStorage.getItem(storageKey);
    if (!dismissed) setVisible(true);
  }, [storageKey]);

  function dismiss() {
    localStorage.setItem(storageKey, "1");
    setVisible(false);
  }

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
      <span className="flex-1 leading-relaxed">
        You&apos;re reviewing this contract as a collaborator from{" "}
        <strong className="font-medium">{orgName}</strong>.
      </span>
      <button
        type="button"
        onClick={dismiss}
        className="shrink-0 rounded text-amber-600 transition-colors hover:text-amber-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        aria-label="Dismiss notice"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
