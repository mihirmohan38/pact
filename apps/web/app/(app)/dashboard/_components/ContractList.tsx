/**
 * ContractList — renders the list of contracts on the dashboard.
 *
 * Pure display component — all data passed as props from the dashboard
 * server component (avoids an HTTP round-trip on the same server).
 */

import Link from "next/link";
import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
          </tr>
        </thead>
        <tbody>
          {contracts.map((contract) => (
            <tr
              key={contract.id}
              className="border-b border-border/50 transition-colors last:border-0 hover:bg-muted/40"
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
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
