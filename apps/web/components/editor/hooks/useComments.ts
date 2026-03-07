/**
 * useComments — client-side hook for loading and managing comments.
 *
 * Fetches all comments for a contract from the API, provides mutation
 * helpers (create, resolve, delete, reply), and manages optimistic
 * update state. The hook re-fetches after every mutation.
 */

import { useCallback, useEffect, useState } from "react";

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CommentThread {
  id: string;
  commentId: string;
  authorId: string;
  authorDisplayName: string;
  body: string;
  visibility: "internal" | "external";
  party: "internal" | "counterparty";
  createdAt: string;
  editedAt: string | null;
}

export interface Comment {
  id: string;
  contractId: string;
  anchorMarkId: string;
  visibility: "internal" | "external";
  party: "internal" | "counterparty";
  authorId: string;
  authorDisplayName: string;
  isImported: boolean;
  resolvedAt: string | null;
  resolvedBy: string | null;
  createdAt: string;
  threads: CommentThread[];
}

interface UseCommentsOptions {
  /** Called after every significant mutation (create, resolve, delete, reply). */
  onMutate?: () => void;
}

interface UseCommentsReturn {
  comments: Comment[];
  loading: boolean;
  error: string | null;
  /** Create a new comment on a text selection. Returns the new comment ID. */
  createComment: (anchorMarkId: string, body: string, visibility?: "internal" | "external") => Promise<string | null>;
  /** Resolve or unresolve a comment. */
  resolveComment: (commentId: string, resolved: boolean) => Promise<void>;
  /** Delete a comment. */
  deleteComment: (commentId: string) => Promise<void>;
  /** Add a reply to a comment thread. */
  addReply: (commentId: string, body: string, visibility?: "internal" | "external") => Promise<void>;
  /** Re-fetch comments from the server. */
  refetch: () => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useComments(contractId: string, options?: UseCommentsOptions): UseCommentsReturn {
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchComments = useCallback(async () => {
    try {
      const res = await fetch(`/api/contracts/${contractId}/comments`);
      if (!res.ok) {
        const body = await res.json().catch(() => ({ error: "Unknown error" }));
        setError(body.error ?? "Failed to load comments");
        return;
      }
      const data = await res.json();
      setComments(data.comments ?? []);
      setError(null);
    } catch {
      setError("Failed to load comments");
    } finally {
      setLoading(false);
    }
  }, [contractId]);

  useEffect(() => {
    fetchComments();
  }, [fetchComments]);

  const createComment = useCallback(
    async (anchorMarkId: string, body: string, visibility: "internal" | "external" = "internal"): Promise<string | null> => {
      try {
        const res = await fetch(`/api/contracts/${contractId}/comments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            anchorMarkId,
            visibility,
            body,
          }),
        });
        if (!res.ok) return null;
        const data = await res.json();
        const created = data.comment;
        if (created) {
          // Optimistic insert — bubble appears immediately without waiting
          // for the full refetch. Background refetch reconciles with server.
          const optimistic: Comment = {
            id: created.id,
            contractId: created.contractId ?? contractId,
            anchorMarkId: created.anchorMarkId ?? anchorMarkId,
            visibility: created.visibility ?? visibility,
            party: created.party ?? "internal",
            authorId: created.authorId ?? "",
            authorDisplayName: created.authorDisplayName ?? "You",
            isImported: false,
            resolvedAt: null,
            resolvedBy: null,
            createdAt: created.createdAt ?? new Date().toISOString(),
            threads: [
              {
                id: `optimistic-${created.id}`,
                commentId: created.id,
                authorId: created.authorId ?? "",
                authorDisplayName: created.authorDisplayName ?? "You",
                body,
                visibility: created.visibility ?? visibility,
                party: created.party ?? "internal",
                createdAt: created.createdAt ?? new Date().toISOString(),
                editedAt: null,
              },
            ],
          };
          setComments((prev) => [...prev, optimistic]);
        }
        // Background refetch — reconciles optimistic state with server truth.
        fetchComments();
        options?.onMutate?.();
        return created?.id ?? null;
      } catch {
        return null;
      }
    },
    [contractId, fetchComments, options?.onMutate]
  );

  const resolveComment = useCallback(
    async (commentId: string, resolved: boolean) => {
      await fetch(`/api/comments/${commentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolved }),
      });
      await fetchComments();
      options?.onMutate?.();
    },
    [fetchComments, options?.onMutate]
  );

  const deleteComment = useCallback(
    async (commentId: string) => {
      await fetch(`/api/comments/${commentId}`, {
        method: "DELETE",
      });
      await fetchComments();
      options?.onMutate?.();
    },
    [fetchComments, options?.onMutate]
  );

  const addReply = useCallback(
    async (commentId: string, body: string, visibility: "internal" | "external" = "internal") => {
      await fetch(`/api/comments/${commentId}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, visibility }),
      });
      await fetchComments();
      options?.onMutate?.();
    },
    [fetchComments, options?.onMutate]
  );

  return {
    comments,
    loading,
    error,
    createComment,
    resolveComment,
    deleteComment,
    addReply,
    refetch: fetchComments,
  };
}
