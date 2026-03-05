"use client";

/**
 * ContractList — renders the list of contracts on the dashboard.
 *
 * Each row has a three-dots (⋮) action menu with:
 *   - Rename (opens a dialog with title input)
 *   - Download .docx (fetches server-side export endpoint)
 *   - Delete (AlertDialog confirmation → soft-delete)
 *
 * After rename/delete: calls router.refresh() to re-fetch server data.
 */

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  FileText,
  MoreVertical,
  Pencil,
  Download,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { ContractStatus } from "@pact/types";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface ContractRow {
  id: string;
  title: string;
  contractType: string | null;
  status: ContractStatus;
  updatedAt: Date;
}

// ─── Status badge ─────────────────────────────────────────────────────────────

// These are intentional semantic colors, not generic design tokens —
// each maps to a distinct contract lifecycle state.
const STATUS_STYLES: Record<ContractStatus, string> = {
  draft:       "bg-gray-100 text-gray-600",
  in_review:   "bg-blue-100 text-blue-700",
  negotiating: "bg-amber-100 text-amber-700",
  executed:    "bg-green-100 text-green-700",
  archived:    "bg-gray-50 text-gray-400",
};

const STATUS_LABELS: Record<ContractStatus, string> = {
  draft:       "Draft",
  in_review:   "In Review",
  negotiating: "Negotiating",
  executed:    "Executed",
  archived:    "Archived",
};

function StatusBadge({ status }: { status: ContractStatus }) {
  return (
    <Badge
      variant="outline"
      className={`border-0 text-xs font-medium ${STATUS_STYLES[status]}`}
    >
      {STATUS_LABELS[status]}
    </Badge>
  );
}

// ─── Relative time ────────────────────────────────────────────────────────────

function relativeTime(date: Date): string {
  const diff = Date.now() - date.getTime();
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return rtf.format(-seconds, "second");

  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return rtf.format(-minutes, "minute");

  const hours = Math.floor(diff / 3_600_000);
  if (hours < 24) return rtf.format(-hours, "hour");

  const days = Math.floor(diff / 86_400_000);
  if (days < 30) return rtf.format(-days, "day");

  const months = Math.floor(diff / (30 * 86_400_000));
  if (months < 12) return rtf.format(-months, "month");

  return rtf.format(-Math.floor(diff / (365 * 86_400_000)), "year");
}

// ─── Empty state ──────────────────────────────────────────────────────────────

function EmptyState() {
  return (
    <div className="rounded-xl border border-dashed border-border bg-white/60 px-6 py-20 text-center">
      <div className="mx-auto mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-muted">
        <FileText className="h-5 w-5 text-muted-foreground" />
      </div>
      <p className="text-sm font-medium text-foreground">No contracts yet</p>
      <p className="mx-auto mt-1.5 max-w-[280px] text-sm leading-relaxed text-muted-foreground">
        Create your first contract or import a .docx file to get started.
      </p>
    </div>
  );
}

// ─── Contract row action menu ─────────────────────────────────────────────────

function ContractActions({ contract }: { contract: ContractRow }) {
  const router = useRouter();

  // ── Rename state ───────────────────────────────────────────────────────────
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState(contract.title);
  const [renameLoading, setRenameLoading] = useState(false);
  const [renameError, setRenameError] = useState<string | null>(null);

  // ── Delete state ───────────────────────────────────────────────────────────
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // ── Download state ─────────────────────────────────────────────────────────
  const [downloading, setDownloading] = useState(false);

  // ── Rename handler ─────────────────────────────────────────────────────────
  async function handleRename() {
    const trimmed = renameValue.trim();
    if (!trimmed) {
      setRenameError("Title cannot be empty.");
      return;
    }
    if (trimmed === contract.title) {
      setRenameOpen(false);
      return;
    }

    setRenameLoading(true);
    setRenameError(null);

    try {
      const res = await fetch(`/api/contracts/${contract.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: trimmed }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Failed to rename contract.");
      }
      setRenameOpen(false);
      router.refresh();
    } catch (err) {
      setRenameError(
        err instanceof Error ? err.message : "Failed to rename contract."
      );
    } finally {
      setRenameLoading(false);
    }
  }

  // ── Download handler ───────────────────────────────────────────────────────
  async function handleDownload() {
    setDownloading(true);
    try {
      const res = await fetch(`/api/contracts/${contract.id}/export`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Failed to download contract.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;

      // Use the filename from Content-Disposition if available, else fallback.
      const disposition = res.headers.get("Content-Disposition");
      const filenameMatch = disposition?.match(/filename="([^"]+)"/);
      anchor.download = filenameMatch?.[1] ?? `${contract.title}.docx`;

      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);
    } catch (err) {
      alert(
        err instanceof Error ? err.message : "Failed to download contract."
      );
    } finally {
      setDownloading(false);
    }
  }

  // ── Delete handler ─────────────────────────────────────────────────────────
  async function handleDelete() {
    setDeleteLoading(true);
    try {
      const res = await fetch(`/api/contracts/${contract.id}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error ?? "Failed to delete contract.");
      }
      setDeleteOpen(false);
      router.refresh();
    } catch (err) {
      alert(
        err instanceof Error ? err.message : "Failed to delete contract."
      );
    } finally {
      setDeleteLoading(false);
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label={`Actions for ${contract.title}`}
          >
            <MoreVertical className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          <DropdownMenuItem
            onSelect={() => {
              setRenameValue(contract.title);
              setRenameError(null);
              setRenameOpen(true);
            }}
          >
            <Pencil className="size-4" />
            Rename
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={handleDownload}
            disabled={downloading}
          >
            <Download className="size-4" />
            {downloading ? "Downloading…" : "Download"}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => setDeleteOpen(true)}
            className="text-destructive focus:text-destructive"
          >
            <Trash2 className="size-4" />
            Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* ── Rename dialog ─────────────────────────────────────────────────── */}
      <Dialog open={renameOpen} onOpenChange={setRenameOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Rename contract</DialogTitle>
            <DialogDescription>
              Enter a new title for this contract.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleRename();
            }}
          >
            <div className="grid gap-2 py-4">
              <Label htmlFor="rename-title">Title</Label>
              <Input
                id="rename-title"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                autoFocus
                disabled={renameLoading}
              />
              {renameError && (
                <p className="text-sm text-destructive">{renameError}</p>
              )}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenameOpen(false)}
                disabled={renameLoading}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={renameLoading}>
                {renameLoading ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* ── Delete confirmation ───────────────────────────────────────────── */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete contract?</AlertDialogTitle>
            <AlertDialogDescription>
              &ldquo;{contract.title}&rdquo; will be permanently removed.
              This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteLoading}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={handleDelete}
              disabled={deleteLoading}
            >
              {deleteLoading ? "Deleting…" : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ─── ContractList ─────────────────────────────────────────────────────────────

export function ContractList({ contracts }: { contracts: ContractRow[] }) {
  if (contracts.length === 0) {
    return <EmptyState />;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-white">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-border text-left">
            <th className="px-5 py-3.5 font-medium text-muted-foreground">Title</th>
            <th className="px-5 py-3.5 font-medium text-muted-foreground">Type</th>
            <th className="px-5 py-3.5 font-medium text-muted-foreground">Status</th>
            <th className="px-5 py-3.5 text-right font-medium text-muted-foreground">
              Updated
            </th>
            {/* Actions column — no header */}
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {contracts.map((contract) => (
            <tr
              key={contract.id}
              className="group/row border-b border-border/50 transition-colors last:border-0 hover:bg-muted/40"
            >
              <td className="px-5 py-3.5 font-medium text-foreground">
                <Link
                  href={`/contracts/${contract.id}`}
                  className="transition-colors hover:text-primary"
                >
                  {contract.title}
                </Link>
              </td>
              <td className="px-5 py-3.5 text-muted-foreground">
                {contract.contractType ?? "—"}
              </td>
              <td className="px-5 py-3.5">
                <StatusBadge status={contract.status} />
              </td>
              <td className="px-5 py-3.5 text-right text-muted-foreground">
                <time dateTime={contract.updatedAt.toISOString()}>
                  {relativeTime(contract.updatedAt)}
                </time>
              </td>
              <td className="px-2 py-3.5">
                <ContractActions contract={contract} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
