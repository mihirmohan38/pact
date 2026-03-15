"use client";

/**
 * ShareDialog — sharing UI for the contract editor.
 *
 * Two-section layout:
 *   "Your team"    — internal invitees, isExternal = false, default role: editor
 *   "Counterparty" — external invitees, isExternal = true, default role: reviewer
 *                    (editor role is blocked for counterparty with tooltip explanation)
 *
 * On open:
 *   - Fetches GET /api/contracts/[contractId]/share/access to show existing rows.
 *
 * Invite flow:
 *   - Type email + press Enter or comma to stage an invitee.
 *   - Each staged invitee has a role dropdown and an × remove button.
 *   - Optional expiry date picker below the two sections.
 *   - "Done" → POST /api/contracts/[contractId]/share/invite with all staged invitees.
 *
 * Existing access list:
 *   - Shown at the bottom, with "Revoke" action per row.
 *   - DELETE /api/contracts/[contractId]/share/access/[accessId] removes a row (soft-delete).
 *
 * Design decisions (per DESIGN.md):
 *   - Dialog uses bg-white, border border-border, shadow-sm, rounded-xl card rules.
 *   - "Done" button uses primary (dark forest green) — it's the form submit CTA.
 *   - Section headers use eyebrow label style (text-[11px] font-medium uppercase tracking-[0.1em] text-primary).
 *   - Role badges on existing access rows use the secondary text level only.
 *   - No green tint backgrounds. No decorative borders beyond border-border.
 */

import { useState, useRef, useEffect, useCallback, type KeyboardEvent } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { X, Copy, Check, Users, Building2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import type { ContractShareRole } from "@pact/types";

// ─── Types ────────────────────────────────────────────────────────────────────

type Invitee = {
  email: string;
  role: ContractShareRole;
  isExternal: boolean;
};

type AccessRow = {
  id: string;
  email: string;
  role: ContractShareRole;
  isExternal: boolean;
  expiresAt: string | null;
  revokedAt: string | null;
  userId: string | null;
  createdAt: string;
};

// ─── Props ────────────────────────────────────────────────────────────────────

interface ShareDialogProps {
  contractId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

// ─── Role helpers ─────────────────────────────────────────────────────────────

/** Human-readable label for a share role. */
const ROLE_LABELS: Record<ContractShareRole, string> = {
  viewer:    "Viewer",
  commenter: "Commenter",
  reviewer:  "Reviewer",
  editor:    "Editor",
};

/** Brief description shown below each role option in the dropdown. */
const ROLE_DESCRIPTIONS: Record<ContractShareRole, string> = {
  viewer:    "Can read, no edits or comments",
  commenter: "Can read and add comments",
  reviewer:  "Can read, comment, and redline",
  editor:    "Full access — edit, comment, redline",
};

const ORDERED_ROLES: ContractShareRole[] = ["viewer", "commenter", "reviewer", "editor"];

// ─── EmailInput ───────────────────────────────────────────────────────────────

/**
 * EmailInput — controlled single-line email input.
 * Commits the email on Enter, comma, or blur (if non-empty).
 * Renders with a lightweight border that matches the rest of the form.
 */
interface EmailInputProps {
  value: string;
  onChange: (v: string) => void;
  onCommit: (email: string) => void;
  placeholder: string;
  disabled?: boolean;
}

function EmailInput({ value, onChange, onCommit, placeholder, disabled }: EmailInputProps) {
  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      const trimmed = value.trim().replace(/,$/, "");
      if (trimmed) onCommit(trimmed);
    }
  };

  const handleBlur = () => {
    const trimmed = value.trim();
    if (trimmed) onCommit(trimmed);
  };

  return (
    <Input
      type="email"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
      placeholder={placeholder}
      disabled={disabled}
      className="h-9 text-sm"
      autoComplete="off"
    />
  );
}

// ─── StagedInviteeRow ─────────────────────────────────────────────────────────

/**
 * StagedInviteeRow — a staged (not yet submitted) invitee row.
 * Shows email, role dropdown, and × remove button.
 * Editor option is disabled for counterparty section.
 */
interface StagedInviteeRowProps {
  invitee: Invitee;
  onRoleChange: (role: ContractShareRole) => void;
  onRemove: () => void;
  disableEditor: boolean;
}

function StagedInviteeRow({ invitee, onRoleChange, onRemove, disableEditor }: StagedInviteeRowProps) {
  return (
    <div className="flex items-center gap-2 py-1">
      <span className="min-w-0 flex-1 truncate text-sm text-foreground">
        {invitee.email}
      </span>

      {/* Role select — editor greyed out for counterparty section */}
      <Select
        value={invitee.role}
        onValueChange={(v) => onRoleChange(v as ContractShareRole)}
      >
        <SelectTrigger className="h-8 w-[130px] shrink-0 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ORDERED_ROLES.map((role) => {
            const isDisabled = disableEditor && role === "editor";
            return isDisabled ? (
              <Tooltip key={role}>
                <TooltipTrigger asChild>
                  {/*
                   * Wrapping in a span because SelectItem doesn't forward refs
                   * cleanly when disabled. The span captures hover for tooltip.
                   */}
                  <span className="block">
                    <SelectItem
                      value={role}
                      disabled
                      className="cursor-not-allowed opacity-40"
                    >
                      {ROLE_LABELS[role]}
                    </SelectItem>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="left" className="max-w-[200px] text-xs">
                  Editor access is not available for counterparty contacts.
                </TooltipContent>
              </Tooltip>
            ) : (
              <SelectItem key={role} value={role}>
                <div className="flex flex-col gap-0.5">
                  <span>{ROLE_LABELS[role]}</span>
                  <span className="text-[11px] text-muted-foreground">
                    {ROLE_DESCRIPTIONS[role]}
                  </span>
                </div>
              </SelectItem>
            );
          })}
        </SelectContent>
      </Select>

      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${invitee.email}`}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

// ─── ExistingAccessRow ────────────────────────────────────────────────────────

/**
 * ExistingAccessRow — a confirmed access row already in the DB.
 * Shows email, role badge, party label, and Revoke button.
 */
interface ExistingAccessRowProps {
  access: AccessRow;
  onRevoke: (id: string) => void;
  revoking: boolean;
}

function ExistingAccessRow({ access, onRevoke, revoking }: ExistingAccessRowProps) {
  const isRevoked = access.revokedAt !== null;

  return (
    <div
      className={cn(
        "flex items-center gap-2 py-1.5",
        isRevoked && "opacity-50"
      )}
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm text-foreground">{access.email}</p>
        <p className="text-xs text-muted-foreground">
          {access.isExternal ? "Counterparty" : "Your team"} ·{" "}
          {ROLE_LABELS[access.role]}
          {isRevoked && " · Revoked"}
          {access.expiresAt && !isRevoked && (
            <> · Expires {new Date(access.expiresAt).toLocaleDateString()}</>
          )}
        </p>
      </div>

      {!isRevoked && (
        <button
          type="button"
          onClick={() => onRevoke(access.id)}
          disabled={revoking}
          className="shrink-0 text-xs text-muted-foreground transition-colors hover:text-destructive disabled:opacity-50"
        >
          Revoke
        </button>
      )}
    </div>
  );
}

// ─── ShareDialog ──────────────────────────────────────────────────────────────

export function ShareDialog({ contractId, open, onOpenChange }: ShareDialogProps) {
  // ── Email inputs ───────────────────────────────────────────────────────────
  const [teamInput, setTeamInput] = useState("");
  const [counterpartyInput, setCounterpartyInput] = useState("");

  // ── Staged invitees (pending submit) ──────────────────────────────────────
  const [teamInvitees, setTeamInvitees] = useState<Invitee[]>([]);
  const [counterpartyInvitees, setCounterpartyInvitees] = useState<Invitee[]>([]);


  // ── Existing accesses (from API) ───────────────────────────────────────────
  const [existingAccesses, setExistingAccesses] = useState<AccessRow[]>([]);
  const [accessesLoading, setAccessesLoading] = useState(false);

  // ── Submission state ───────────────────────────────────────────────────────
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  // ── Copy link state ────────────────────────────────────────────────────────
  const [copied, setCopied] = useState(false);
  const copyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Fetch existing accesses on open ───────────────────────────────────────
  const fetchAccesses = useCallback(async () => {
    setAccessesLoading(true);
    try {
      const res = await fetch(`/api/contracts/${contractId}/share/access`);
      if (!res.ok) return;
      const body = await res.json() as { accesses: AccessRow[] };
      setExistingAccesses(body.accesses ?? []);
    } catch {
      // Non-fatal — dialog still usable without existing list.
    } finally {
      setAccessesLoading(false);
    }
  }, [contractId]);

  useEffect(() => {
    if (open) {
      void fetchAccesses();
    } else {
      // Reset staged invitees when dialog closes.
      setTeamInvitees([]);
      setCounterpartyInvitees([]);
      setTeamInput("");
      setCounterpartyInput("");
    }
  }, [open, fetchAccesses]);

  // Cleanup copy timeout on unmount.
  useEffect(() => {
    return () => {
      if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    };
  }, []);

  // ── Helpers to stage invitees ──────────────────────────────────────────────

  /**
   * Validates an email address using a basic regex.
   * Returns true if the format looks valid.
   */
  function isValidEmail(email: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  /**
   * Adds an email to the team section (isExternal = false).
   * Clears the team input. Silently ignores duplicates or invalid addresses.
   */
  function commitTeamEmail(email: string) {
    setTeamInput("");
    if (!isValidEmail(email)) {
      toast.error(`That doesn't look like a valid email. Check "${email}" and try again.`);
      return;
    }
    // Prevent duplicates across both sections.
    const alreadyStaged =
      teamInvitees.some((i) => i.email.toLowerCase() === email.toLowerCase()) ||
      counterpartyInvitees.some((i) => i.email.toLowerCase() === email.toLowerCase());
    if (alreadyStaged) return;

    setTeamInvitees((prev) => [
      ...prev,
      { email, role: "editor", isExternal: false },
    ]);
  }

  /**
   * Adds an email to the counterparty section (isExternal = true).
   * Clears the counterparty input. Silently ignores duplicates or invalid addresses.
   */
  function commitCounterpartyEmail(email: string) {
    setCounterpartyInput("");
    if (!isValidEmail(email)) {
      toast.error(`That doesn't look like a valid email. Check "${email}" and try again.`);
      return;
    }
    const alreadyStaged =
      teamInvitees.some((i) => i.email.toLowerCase() === email.toLowerCase()) ||
      counterpartyInvitees.some((i) => i.email.toLowerCase() === email.toLowerCase());
    if (alreadyStaged) return;

    setCounterpartyInvitees((prev) => [
      ...prev,
      { email, role: "reviewer", isExternal: true },
    ]);
  }

  // ── Role change helpers ────────────────────────────────────────────────────

  function updateTeamRole(email: string, role: ContractShareRole) {
    setTeamInvitees((prev) =>
      prev.map((i) => (i.email === email ? { ...i, role } : i))
    );
  }

  function updateCounterpartyRole(email: string, role: ContractShareRole) {
    // Guard: editor is never allowed for counterparty.
    const safeRole = role === "editor" ? "reviewer" : role;
    setCounterpartyInvitees((prev) =>
      prev.map((i) => (i.email === email ? { ...i, role: safeRole } : i))
    );
  }

  // ── Remove staged invitees ─────────────────────────────────────────────────

  function removeTeamInvitee(email: string) {
    setTeamInvitees((prev) => prev.filter((i) => i.email !== email));
  }

  function removeCounterpartyInvitee(email: string) {
    setCounterpartyInvitees((prev) => prev.filter((i) => i.email !== email));
  }

  // ── Copy link ─────────────────────────────────────────────────────────────

  async function handleCopyLink() {
    const url = `${window.location.origin}/contracts/${contractId}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Fallback for browsers where clipboard API is restricted.
      window.prompt("Copy this link:", url);
    }
    setCopied(true);
    if (copyTimeoutRef.current) clearTimeout(copyTimeoutRef.current);
    copyTimeoutRef.current = setTimeout(() => setCopied(false), 2000);
  }

  // ── Revoke existing access ─────────────────────────────────────────────────

  async function handleRevoke(accessId: string) {
    setRevokingId(accessId);
    try {
      const res = await fetch(
        `/api/contracts/${contractId}/share/access/${accessId}`,
        { method: "DELETE" }
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        toast.error(body.error ?? "Couldn't revoke access. Try again.");
        return;
      }
      await fetchAccesses();
      toast.success("Access revoked");
    } catch {
      toast.error("Couldn't revoke access. Check your connection and try again.");
    } finally {
      setRevokingId(null);
    }
  }

  // ── Submit invitees ────────────────────────────────────────────────────────

  async function handleDone() {
    // Commit any unsubmitted text still in the input fields.
    const pendingTeam = teamInput.trim();
    const pendingCounterparty = counterpartyInput.trim();

    let finalTeam = [...teamInvitees];
    let finalCounterparty = [...counterpartyInvitees];

    if (pendingTeam && isValidEmail(pendingTeam)) {
      const alreadyPresent = finalTeam.some(
        (i) => i.email.toLowerCase() === pendingTeam.toLowerCase()
      );
      if (!alreadyPresent) {
        finalTeam = [...finalTeam, { email: pendingTeam, role: "editor", isExternal: false }];
      }
      setTeamInput("");
    }

    if (pendingCounterparty && isValidEmail(pendingCounterparty)) {
      const alreadyPresent = finalCounterparty.some(
        (i) => i.email.toLowerCase() === pendingCounterparty.toLowerCase()
      );
      if (!alreadyPresent) {
        finalCounterparty = [
          ...finalCounterparty,
          { email: pendingCounterparty, role: "reviewer", isExternal: true },
        ];
      }
      setCounterpartyInput("");
    }

    const allInvitees: Invitee[] = [...finalTeam, ...finalCounterparty];

    if (allInvitees.length === 0) {
      onOpenChange(false);
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(`/api/contracts/${contractId}/share/invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invitees: allInvitees }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        toast.error(body.error ?? "Couldn't send invitations. Try again.");
        return;
      }

      const body = await res.json() as { invited: unknown[]; emailFailures?: string[] };
      const count = allInvitees.length;
      toast.success(
        count === 1
          ? "Invite sent"
          : `${count} invites sent`
      );

      // Warn if any emails failed to send — sharer should share the link manually.
      if (body.emailFailures && body.emailFailures.length > 0) {
        toast.warning(
          `Couldn't deliver email to ${body.emailFailures.join(", ")}. Share the link manually using the copy button below.`
        );
      }

      // Reset staged lists.
      setTeamInvitees([]);
      setCounterpartyInvitees([]);

      // Refresh existing accesses to show the new rows.
      await fetchAccesses();

      onOpenChange(false);
    } catch {
      toast.error("Couldn't send invitations. Check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  // ── Active access rows (non-revoked) and revoked rows (for audit display) ──
  // Show active rows first, then revoked below (greyed).
  const activeAccesses = existingAccesses.filter((a) => !a.revokedAt);
  const revokedAccesses = existingAccesses.filter((a) => a.revokedAt);

  const hasAnyStagedInvitees = teamInvitees.length > 0 || counterpartyInvitees.length > 0;
  const hasPendingInput =
    isValidEmail(teamInput.trim()) || isValidEmail(counterpartyInput.trim());

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-lg">
        <DialogHeader className="shrink-0">
          <DialogTitle className="font-serif text-[18px] font-semibold leading-[1.2] tracking-[-0.01em]">
            Share contract
          </DialogTitle>
        </DialogHeader>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto pr-1">

          {/* ── Your team section ────────────────────────────────────────── */}
          <section className="mb-5">
            <div className="mb-2 flex items-center gap-1.5">
              <Users className="h-3.5 w-3.5 text-primary" strokeWidth={2.5} />
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
                Your team
              </p>
            </div>

            <EmailInput
              value={teamInput}
              onChange={setTeamInput}
              onCommit={commitTeamEmail}
              placeholder="Enter email and press Enter…"
              disabled={isSubmitting}
            />

            {teamInvitees.length > 0 && (
              <div className="mt-2 space-y-0.5">
                {teamInvitees.map((inv) => (
                  <StagedInviteeRow
                    key={inv.email}
                    invitee={inv}
                    onRoleChange={(role) => updateTeamRole(inv.email, role)}
                    onRemove={() => removeTeamInvitee(inv.email)}
                    disableEditor={false}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Divider */}
          <div className="mb-5 border-t border-border" />

          {/* ── Counterparty section ─────────────────────────────────────── */}
          <section className="mb-5">
            <div className="mb-2 flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-primary" strokeWidth={2.5} />
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-primary">
                Counterparty
              </p>
            </div>

            <p className="mb-2 text-xs text-muted-foreground">
              These contacts will only see externally-visible comments. Internal notes
              from your team remain hidden.
            </p>

            <EmailInput
              value={counterpartyInput}
              onChange={setCounterpartyInput}
              onCommit={commitCounterpartyEmail}
              placeholder="Enter email and press Enter…"
              disabled={isSubmitting}
            />

            {counterpartyInvitees.length > 0 && (
              <div className="mt-2 space-y-0.5">
                {counterpartyInvitees.map((inv) => (
                  <StagedInviteeRow
                    key={inv.email}
                    invitee={inv}
                    onRoleChange={(role) => updateCounterpartyRole(inv.email, role)}
                    onRemove={() => removeCounterpartyInvitee(inv.email)}
                    disableEditor={true}
                  />
                ))}
              </div>
            )}
          </section>

          {/* ── Existing accesses ─────────────────────────────────────────── */}
          {(activeAccesses.length > 0 || revokedAccesses.length > 0) && (
            <section>
              {(hasAnyStagedInvitees || hasPendingInput) && (
                <div className="mb-3 border-t border-border" />
              )}

              <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.1em] text-muted-foreground">
                Current access
              </p>

              {accessesLoading ? (
                <p className="py-2 text-sm text-muted-foreground">Loading…</p>
              ) : (
                <div className="space-y-0">
                  {activeAccesses.map((access) => (
                    <ExistingAccessRow
                      key={access.id}
                      access={access}
                      onRevoke={handleRevoke}
                      revoking={revokingId === access.id}
                    />
                  ))}
                  {revokedAccesses.map((access) => (
                    <ExistingAccessRow
                      key={access.id}
                      access={access}
                      onRevoke={handleRevoke}
                      revoking={revokingId === access.id}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Empty state when no accesses and nothing staged */}
          {!hasAnyStagedInvitees &&
            !hasPendingInput &&
            activeAccesses.length === 0 &&
            revokedAccesses.length === 0 &&
            !accessesLoading && (
              <p className="py-2 text-sm text-muted-foreground">
                No one else has access to this contract yet.
              </p>
          )}
        </div>

        {/* ── Footer: copy link + done ──────────────────────────────────── */}
        <div className="mt-4 flex shrink-0 items-center justify-between border-t border-border pt-4">
          {/* Copy link button — ghost style, icon + text */}
          <button
            type="button"
            onClick={handleCopyLink}
            className={cn(
              "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm transition-colors",
              copied
                ? "text-primary"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            {copied ? (
              <Check className="h-[14px] w-[14px]" strokeWidth={2.5} />
            ) : (
              <Copy className="h-[14px] w-[14px]" strokeWidth={2.5} />
            )}
            {copied ? "Copied!" : "Copy link"}
          </button>

          {/* Done — primary CTA */}
          <Button
            onClick={handleDone}
            disabled={isSubmitting}
            className="bg-primary px-5 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90"
          >
            {isSubmitting ? "Sending…" : "Done"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
