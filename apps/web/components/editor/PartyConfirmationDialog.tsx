"use client";

/**
 * PartyConfirmationDialog — floating card that appears over the editor canvas
 * after a .docx import completes and a Haiku quick scan runs.
 *
 * Compact: just party name fields, swap button, confirm/skip actions, and a
 * link to open the AI Review panel for the full quick scan summary.
 *
 * Positioned top-left of the editor canvas (absolute within the canvas div).
 * Doesn't displace the document or conflict with the right-side annotations panel.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeftRight, Check, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  resolvePartyNames,
  swapParties,
  buildConfirmPayload,
} from "@/lib/ai/party-confirmation";
import { quickScanResultSchema } from "@/lib/ai/schemas";
import type { QuickScanResult } from "@/lib/ai/schemas";

// ─── Types ──────────────────────────────────────────────────────────────────────

interface PartyConfirmationDialogProps {
  contractId: string;
  /** Party names from regex detection (available immediately after import) */
  initialParties: { user: string; counterparty: string } | null;
  /** Existing contract type from the create dialog, if user selected one */
  existingContractType: string | null;
  /** Called when user dismisses the dialog (X button) */
  onConfirm: () => void;
  /** Called after user confirms parties (PATCH succeeded) */
  onPartiesConfirmed?: () => void;
  /** Open the AI Review panel to show the quick scan summary */
  onViewQuickSummary?: () => void;
  /** Called when quick scan data arrives (so parent can update AI panel) */
  onQuickScanReady?: (data: QuickScanResult) => void;
}

// ─── Constants ──────────────────────────────────────────────────────────────────

const POLL_INTERVAL_MS = 2000;
const POLL_TIMEOUT_MS = 30000; // 30s — generous for Vercel cold starts + Haiku latency

// ─── Component ──────────────────────────────────────────────────────────────────

export function PartyConfirmationDialog({
  contractId,
  initialParties,
  existingContractType,
  onConfirm,
  onPartiesConfirmed,
  onViewQuickSummary,
  onQuickScanReady,
}: PartyConfirmationDialogProps) {
  // ── State ───────────────────────────────────────────────────────────────────

  const [parties, setParties] = useState(initialParties);
  const [definedTerms, setDefinedTerms] = useState<{ user: string; counterparty: string } | null>(null);
  const [quickScan, setQuickScan] = useState<QuickScanResult | null>(null);
  const [isPolling, setIsPolling] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [visible, setVisible] = useState(false);

  const pollStartRef = useRef(Date.now());
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Fade-in on mount ──────────────────────────────────────────────────────

  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);

  // ── Poll for quick scan results ─────────────────────────────────────────────

  useEffect(() => {
    if (!isPolling) return;

    async function poll() {
      try {
        const res = await fetch(`/api/contracts/${contractId}`);
        if (!res.ok) return;

        const { contract } = await res.json();

        // Don't populate fields from regex-set party names on the contract row.
        // Regex names are often dirty (include parenthetical terms, partial matches).
        // Wait for the quick scan to arrive with clean AI-extracted names.
        // Regex names stay in the DB as a silent fallback only.

        if (contract.quickScan) {
          const parsed = quickScanResultSchema.safeParse(contract.quickScan);
          if (parsed.success) {
            setQuickScan(parsed.data);
            onQuickScanReady?.(parsed.data);

            // Initialize defined terms from quick scan
            if (parsed.data.userDefinedTerm || parsed.data.counterpartyDefinedTerm) {
              setDefinedTerms({
                user: parsed.data.userDefinedTerm || "",
                counterparty: parsed.data.counterpartyDefinedTerm || "",
              });
            }

            // Update party names from quick scan (more reliable than regex).
            const resolved = resolvePartyNames(parsed.data);
            if (resolved) {
              setParties(resolved);
            } else if (parsed.data.userPartyName || parsed.data.counterpartyName) {
              setParties((prev) => ({
                user: parsed.data.userPartyName || prev?.user || "",
                counterparty: parsed.data.counterpartyName || prev?.counterparty || "",
              }));
            }

            setIsPolling(false);
            return;
          }
        }
      } catch {
        // Network error — keep polling
      }

      if (Date.now() - pollStartRef.current > POLL_TIMEOUT_MS) {
        // Quick scan didn't arrive in time — fall back to regex names from DB
        // so the user at least has something to work with.
        try {
          const res = await fetch(`/api/contracts/${contractId}`);
          if (res.ok) {
            const { contract } = await res.json();
            if (!parties && (contract.userPartyName || contract.counterpartyName)) {
              setParties({
                user: contract.userPartyName || "",
                counterparty: contract.counterpartyName || "",
              });
            }
          }
        } catch {
          // Non-critical — fields stay empty, user can type manually.
        }
        setIsPolling(false);
      }
    }

    poll();
    pollTimerRef.current = setInterval(poll, POLL_INTERVAL_MS);

    return () => {
      if (pollTimerRef.current) {
        clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- onQuickScanReady is a callback prop (stable via parent); parties is intentionally excluded to avoid re-triggering polls on user edits
  }, [isPolling, contractId]);

  // ── Handlers ────────────────────────────────────────────────────────────────

  const handleSwap = useCallback(() => {
    if (!parties) return;
    setParties(swapParties(parties));
    if (definedTerms) {
      setDefinedTerms({ user: definedTerms.counterparty, counterparty: definedTerms.user });
    }
  }, [parties, definedTerms]);

  const handleConfirm = useCallback(async () => {
    setIsSubmitting(true);
    try {
      const payload = buildConfirmPayload(
        parties,
        quickScan,
        existingContractType
      );

      if (Object.keys(payload).length > 0) {
        await fetch(`/api/contracts/${contractId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
    } catch {
      // Non-blocking — contract still opens fine
    }
    setIsSubmitting(false);
    setConfirmed(true);
    onPartiesConfirmed?.();
  }, [parties, quickScan, existingContractType, contractId, onPartiesConfirmed]);


  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div
      className="absolute left-6 top-6 z-30 w-[340px] rounded-xl border border-border bg-white shadow-lg transition-all duration-300 ease-out"
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "translateY(0)" : "translateY(-8px)",
      }}
    >
      <div className="p-5">
        {/* ── Confirmed state — show success + AI summary link ─────────── */}
        {confirmed ? (
          <div>
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/10">
                  <Check size={12} strokeWidth={2.5} className="text-primary" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">Parties confirmed</p>
                  <p className="text-xs text-muted-foreground">
                    {parties?.user && parties?.counterparty
                      ? `${parties.user} vs ${parties.counterparty}`
                      : "Saved successfully"}
                  </p>
                </div>
              </div>
              <button
                onClick={onConfirm}
                className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground hover:bg-black/[0.04]"
                aria-label="Dismiss"
              >
                <X size={14} strokeWidth={2} />
              </button>
            </div>
            {onViewQuickSummary && (
              <button
                onClick={() => {
                  onViewQuickSummary();
                  onConfirm();
                }}
                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-md border border-border py-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground hover:border-foreground/20"
              >
                <Sparkles size={12} strokeWidth={2} />
                View AI summary
              </button>
            )}
          </div>
        ) : (
        <>
        {/* ── Default state — party fields + confirm ───────────────────── */}
        {/* Header */}
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Confirm parties
            </h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Who&apos;s who in this contract?
            </p>
          </div>
          <button
            onClick={onConfirm}
            disabled={isSubmitting}
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:text-foreground hover:bg-black/[0.04] disabled:opacity-50"
            aria-label="Dismiss"
          >
            <X size={14} strokeWidth={2} />
          </button>
        </div>

        {/* Party fields */}
        <div className="space-y-3">
          {/* Your side */}
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Your side
            </label>
            <Input
              value={parties?.user ?? ""}
              onChange={(e) =>
                setParties((prev) => ({
                  user: e.target.value,
                  counterparty: prev?.counterparty ?? "",
                }))
              }
              placeholder={isPolling ? "Detecting…" : "Your organization"}
              disabled={isSubmitting}
              className="h-8 text-sm"
            />
            {definedTerms?.user && (
              <p className="mt-0.5 text-[11px] text-foreground/30">
                &ldquo;{definedTerms.user}&rdquo; in the contract
              </p>
            )}
          </div>

          {/* Swap button */}
          <div className="flex justify-center">
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={handleSwap}
              disabled={!parties || isSubmitting}
              aria-label="Swap parties"
              className="text-muted-foreground hover:text-foreground"
            >
              <ArrowLeftRight className="size-3.5" strokeWidth={2} />
            </Button>
          </div>

          {/* Counterparty */}
          <div>
            <label className="mb-1 block text-xs text-muted-foreground">
              Counterparty
            </label>
            <Input
              value={parties?.counterparty ?? ""}
              onChange={(e) =>
                setParties((prev) => ({
                  user: prev?.user ?? "",
                  counterparty: e.target.value,
                }))
              }
              placeholder={isPolling ? "Detecting…" : "The other side"}
              disabled={isSubmitting}
              className="h-8 text-sm"
            />
            {definedTerms?.counterparty && (
              <p className="mt-0.5 text-[11px] text-foreground/30">
                &ldquo;{definedTerms.counterparty}&rdquo; in the contract
              </p>
            )}
          </div>
        </div>

        {/* Actions */}
        <div className="mt-4">
          <Button
            onClick={handleConfirm}
            disabled={isSubmitting || !parties?.user?.trim() || !parties?.counterparty?.trim()}
            size="sm"
            className="w-full"
          >
            <Check className="size-3.5" strokeWidth={2.5} />
            {isSubmitting
              ? "Saving…"
              : !parties?.user?.trim() || !parties?.counterparty?.trim()
                ? "Name both sides to continue"
                : "Confirm"}
          </Button>
          {!isSubmitting && (!parties?.user?.trim() || !parties?.counterparty?.trim()) && (
            <p className="mt-2 text-center text-xs text-muted-foreground">
              {!parties?.user?.trim() && !parties?.counterparty?.trim()
                ? "We need both names to take your side"
                : !parties?.user?.trim()
                  ? "Who's on your side?"
                  : "And the other side is…?"}
            </p>
          )}
        </div>

        </>
        )}
      </div>
    </div>
  );
}
