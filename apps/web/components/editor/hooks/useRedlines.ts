/**
 * useRedlines — client-side hook for loading and managing redlines.
 *
 * Mirrors the useComments pattern: fetches all redlines for a contract,
 * provides mutation helpers (create, accept, reject, bulk, reply),
 * and re-fetches after every mutation.
 */

import { useCallback, useEffect, useState } from "react";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface RedlineThread {
  id: string;
  redlineId: string;
  authorId: string;
  authorDisplayName: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
}

export interface Redline {
  id: string;
  contractId: string;
  markId: string;
  changeType: "insert" | "delete" | "modify";
  authorId: string | null;
  authorDisplayName: string;
  party: "internal" | "counterparty";
  status: "pending" | "accepted" | "rejected";
  originalText: string | null;
  proposedText: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  threads: RedlineThread[];
}

interface UseRedlinesReturn {
  redlines: Redline[];
  loading: boolean;
  error: string | null;
  createRedline: (params: {
    markId: string;
    changeType: "insert" | "delete";
    originalText?: string;
    proposedText: string;
  }) => Promise<string | null>;
  /** Update originalText/proposedText for a pending redline (used by deletion run extension). */
  extendDeletion: (dbId: string, originalText: string, proposedText: string) => Promise<void>;
  acceptRedline: (redlineId: string) => Promise<void>;
  rejectRedline: (redlineId: string) => Promise<void>;
  bulkAccept: () => Promise<void>;
  bulkReject: () => Promise<void>;
  addReply: (redlineId: string, body: string) => Promise<void>;
  refetch: () => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useRedlines(contractId: string): UseRedlinesReturn {
  const [redlines, setRedlines] = useState<Redline[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchRedlines = useCallback(async () => {
    try {
      const res = await fetch(`/api/contracts/${contractId}/redlines`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Unknown error" }));
        setError(body.error ?? "Failed to load redlines");
        return;
      }
      const data = await res.json();
      setRedlines(data.redlines ?? []);
      setError(null);
    } catch {
      setError("Failed to load redlines");
    } finally {
      setLoading(false);
    }
  }, [contractId]);

  useEffect(() => {
    fetchRedlines();
  }, [fetchRedlines]);

  const createRedline = useCallback(
    async (params: {
      markId: string;
      changeType: "insert" | "delete";
      originalText?: string;
      proposedText: string;
    }): Promise<string | null> => {
      try {
        const res = await fetch(`/api/contracts/${contractId}/redlines`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            markId: params.markId,
            changeType: params.changeType,
            party: "internal",
            proposedText: params.proposedText,
            ...(params.originalText !== undefined
              ? { originalText: params.originalText }
              : {}),
          }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        await fetchRedlines();
        return data.redline?.id ?? null;
      } catch {
        return null;
      }
    },
    [contractId, fetchRedlines]
  );

  const extendDeletion = useCallback(
    async (dbId: string, originalText: string, proposedText: string): Promise<void> => {
      try {
        await fetch(`/api/redlines/${dbId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ originalText, proposedText }),
        });
        // Optimistic local update — avoids a full refetch on every keystroke.
        setRedlines((prev) =>
          prev.map((r) => (r.id === dbId ? { ...r, originalText, proposedText } : r))
        );
      } catch {
        // Silent fail — the next createRedline/accept/reject refetch will correct state.
      }
    },
    []
  );

  const resolveRedline = useCallback(
    async (redlineId: string, status: "accepted" | "rejected") => {
      await fetch(`/api/redlines/${redlineId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      await fetchRedlines();
    },
    [fetchRedlines]
  );

  const acceptRedline = useCallback(
    (redlineId: string) => resolveRedline(redlineId, "accepted"),
    [resolveRedline]
  );

  const rejectRedline = useCallback(
    (redlineId: string) => resolveRedline(redlineId, "rejected"),
    [resolveRedline]
  );

  const bulkAccept = useCallback(async () => {
    const pending = redlines.filter((r) => r.status === "pending");
    await Promise.all(pending.map((r) => resolveRedline(r.id, "accepted")));
  }, [redlines, resolveRedline]);

  const bulkReject = useCallback(async () => {
    const pending = redlines.filter((r) => r.status === "pending");
    await Promise.all(pending.map((r) => resolveRedline(r.id, "rejected")));
  }, [redlines, resolveRedline]);

  const addReply = useCallback(
    async (redlineId: string, body: string) => {
      await fetch(`/api/redlines/${redlineId}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body }),
      });
      await fetchRedlines();
    },
    [fetchRedlines]
  );

  return {
    redlines,
    loading,
    error,
    createRedline,
    extendDeletion,
    acceptRedline,
    rejectRedline,
    bulkAccept,
    bulkReject,
    addReply,
    refetch: fetchRedlines,
  };
}
