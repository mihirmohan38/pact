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

export function useComments(contractId: string): UseCommentsReturn {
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
        await fetchComments();
        return data.comment?.id ?? null;
      } catch {
        return null;
      }
    },
    [contractId, fetchComments]
  );

  const resolveComment = useCallback(
    async (commentId: string, resolved: boolean) => {
      await fetch(`/api/comments/${commentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resolved }),
      });
      await fetchComments();
    },
    [fetchComments]
  );

  const deleteComment = useCallback(
    async (commentId: string) => {
      await fetch(`/api/comments/${commentId}`, {
        method: "DELETE",
      });
      await fetchComments();
    },
    [fetchComments]
  );

  const addReply = useCallback(
    async (commentId: string, body: string, visibility: "internal" | "external" = "internal") => {
      await fetch(`/api/comments/${commentId}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body, visibility }),
      });
      await fetchComments();
    },
    [fetchComments]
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
