/**
 * ContractList — renders the list of contracts on the dashboard.
 *
 * Pure display component — all data passed as props from the dashboard
 * server component (avoids an HTTP round-trip on the same server).
 * Contract titles always link to the editor (no feature flag gate).
 */

import Link from "next/link";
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

const STATUS_STYLES: Record<ContractStatus, string> = {
  draft: "bg-gray-100 text-gray-600",
  in_review: "bg-blue-100 text-blue-700",
  negotiating: "bg-amber-100 text-amber-700",
  executed: "bg-green-100 text-green-700",
  archived: "bg-gray-50 text-gray-400",
};

const STATUS_LABELS: Record<ContractStatus, string> = {
  draft: "Draft",
  in_review: "In Review",
  negotiating: "Negotiating",
  executed: "Executed",
  archived: "Archived",
};

function StatusBadge({ status }: { status: ContractStatus }) {
  return (
    <Badge
      variant="outline"
      className={`text-xs font-medium border-0 ${STATUS_STYLES[status]}`}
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

// ─── ContractList ─────────────────────────────────────────────────────────────

export function ContractList({ contracts }: { contracts: ContractRow[] }) {
  if (contracts.length === 0) {
    return (
      <div className="rounded-lg border border-gray-200 bg-white">
        <div className="px-6 py-12 text-center text-sm text-gray-400">
          <p className="font-medium text-gray-600 mb-1">No contracts yet</p>
          <p>Create your first contract or import a .docx file to get started.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-gray-200 bg-white overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-gray-100 text-left">
            <th className="px-4 py-3 font-medium text-gray-500">Title</th>
            <th className="px-4 py-3 font-medium text-gray-500">Type</th>
            <th className="px-4 py-3 font-medium text-gray-500">Status</th>
            <th className="px-4 py-3 font-medium text-gray-500 text-right">Updated</th>
          </tr>
        </thead>
        <tbody>
          {contracts.map((contract) => (
            <tr
              key={contract.id}
              className="border-b border-gray-50 last:border-0 hover:bg-gray-50 transition-colors"
            >
              <td className="px-4 py-3 font-medium text-gray-900">
                <Link
                  href={`/contracts/${contract.id}`}
                  className="hover:underline"
                >
                  {contract.title}
                </Link>
              </td>
              <td className="px-4 py-3 text-gray-500">
                {contract.contractType ?? "—"}
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={contract.status} />
              </td>
              <td className="px-4 py-3 text-gray-400 text-right">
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
