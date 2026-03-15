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
  visibility: "internal" | "external";
  party: "internal" | "counterparty";
  createdAt: string;
  editedAt: string | null;
}

export interface Redline {
  id: string;
  contractId: string;
  markId: string;
  // Optional group ID linking a delete + insert pair into a single "replace".
  // Standalone inserts or deletes have groupId = null.
  groupId: string | null;
  changeType: "insert" | "delete" | "modify";
  authorId: string | null;
  authorDisplayName: string;
  party: "internal" | "counterparty";
  status: "pending" | "accepted" | "rejected" | "withdrawn";
  source: "manual" | "ai";
  originalText: string | null;
  proposedText: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
  // Computed server-side (Phase 5) — rendered directly in AnnotationCard.
  statusLabel: string;
  availableActions: ("accept" | "reject" | "withdraw")[];
  threads: RedlineThread[];
}

interface UseRedlinesOptions {
  /** Called after every significant mutation (create, accept, reject, withdraw, bulk, reply). */
  onMutate?: () => void;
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
    groupId?: string;
    source?: "manual" | "ai";
  }) => Promise<string | null>;
  /** Update originalText/proposedText for a pending redline (used by deletion run extension). */
  extendDeletion: (dbId: string, originalText: string, proposedText: string) => Promise<void>;
  /** Update proposedText for a pending insertion redline (used by insertion run coalescing). */
  extendInsertion: (dbId: string, proposedText: string) => Promise<void>;
  /** Delete a redline entirely (used when backspace empties an insertion). */
  deleteRedline: (dbId: string) => Promise<void>;
  acceptRedline: (redlineId: string) => Promise<void>;
  rejectRedline: (redlineId: string) => Promise<void>;
  withdrawRedline: (redlineId: string) => Promise<void>;
  bulkAccept: () => Promise<void>;
  bulkReject: () => Promise<void>;
  addReply: (redlineId: string, body: string, visibility?: "internal" | "external") => Promise<void>;
  refetch: () => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useRedlines(contractId: string, options?: UseRedlinesOptions): UseRedlinesReturn {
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
      groupId?: string;
      source?: "manual" | "ai";
    }): Promise<string | null> => {
      try {
        const res = await fetch(`/api/contracts/${contractId}/redlines`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            markId: params.markId,
            changeType: params.changeType,
            proposedText: params.proposedText,
            ...(params.originalText !== undefined
              ? { originalText: params.originalText }
              : {}),
            ...(params.groupId ? { groupId: params.groupId } : {}),
            ...(params.source ? { source: params.source } : {}),
          }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        const created = data.redline;
        if (created) {
          // Optimistic insert — bubble appears immediately without waiting
          // for the full refetch. The background refetch reconciles with the
          // canonical server data (statusLabel, availableActions, etc.).
          const optimistic: Redline = {
            id: created.id,
            contractId: created.contractId ?? contractId,
            markId: created.markId ?? params.markId,
            groupId: created.groupId ?? params.groupId ?? null,
            changeType: created.changeType ?? params.changeType,
            authorId: created.authorId ?? null,
            authorDisplayName: created.authorDisplayName ?? "You",
            party: created.party ?? "internal",
            status: "pending",
            source: created.source ?? params.source ?? "manual",
            originalText: created.originalText ?? params.originalText ?? null,
            proposedText: created.proposedText ?? params.proposedText,
            resolvedBy: null,
            resolvedAt: null,
            createdAt: created.createdAt ?? new Date().toISOString(),
            statusLabel: "Pending",
            availableActions: [],
            threads: [],
          };
          setRedlines((prev) => [...prev, optimistic]);
        }
        // Background refetch — reconciles optimistic state with server truth.
        fetchRedlines();
        options?.onMutate?.();
        return created?.id ?? null;
      } catch {
        return null;
      }
    },
    [contractId, fetchRedlines, options?.onMutate]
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

  const extendInsertion = useCallback(
    async (dbId: string, proposedText: string): Promise<void> => {
      try {
        await fetch(`/api/redlines/${dbId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ proposedText }),
        });
        // Optimistic local update — avoids a full refetch on every keystroke.
        setRedlines((prev) =>
          prev.map((r) => (r.id === dbId ? { ...r, proposedText } : r))
        );
      } catch {
        // Silent fail — the next refetch will correct state.
      }
    },
    []
  );

  const deleteRedline = useCallback(
    async (dbId: string): Promise<void> => {
      try {
        await fetch(`/api/redlines/${dbId}`, { method: "DELETE" });
        setRedlines((prev) => prev.filter((r) => r.id !== dbId));
      } catch {
        // Silent fail — the next refetch will correct state.
      }
    },
    []
  );

  const resolveRedline = useCallback(
    async (redlineId: string, status: "accepted" | "rejected" | "withdrawn") => {
      await fetch(`/api/redlines/${redlineId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      await fetchRedlines();
      options?.onMutate?.();
    },
    [fetchRedlines, options?.onMutate]
  );

  const acceptRedline = useCallback(
    (redlineId: string) => resolveRedline(redlineId, "accepted"),
    [resolveRedline]
  );

  const rejectRedline = useCallback(
    (redlineId: string) => resolveRedline(redlineId, "rejected"),
    [resolveRedline]
  );

  const withdrawRedline = useCallback(
    (redlineId: string) => resolveRedline(redlineId, "withdrawn"),
    [resolveRedline]
  );

  const bulkAccept = useCallback(async () => {
    await fetch(`/api/contracts/${contractId}/redlines/bulk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "accept" }),
    });
    await fetchRedlines();
    options?.onMutate?.();
  }, [contractId, fetchRedlines, options?.onMutate]);

  const bulkReject = useCallback(async () => {
    await fetch(`/api/contracts/${contractId}/redlines/bulk`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "reject" }),
    });
    await fetchRedlines();
    options?.onMutate?.();
  }, [contractId, fetchRedlines, options?.onMutate]);

  const addReply = useCallback(
    async (redlineId: string, body: string, visibility: "internal" | "external" = "internal") => {
      await fetch(`/api/redlines/${redlineId}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, visibility }),
      });
      await fetchRedlines();
      options?.onMutate?.();
    },
    [fetchRedlines, options?.onMutate]
  );

  return {
    redlines,
    loading,
    error,
    createRedline,
    extendDeletion,
    extendInsertion,
    deleteRedline,
    acceptRedline,
    rejectRedline,
    withdrawRedline,
    bulkAccept,
    bulkReject,
    addReply,
    refetch: fetchRedlines,
  };
}
