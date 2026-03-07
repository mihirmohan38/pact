/**
 * apps/collab — Hocuspocus write guard
 *
 * Enforces role-based write permissions on Yjs document updates.
 *
 * Called from the Hocuspocus `onChange` hook before an update is broadcast
 * to other clients. If the guard rejects the update, the change is not
 * persisted or broadcast.
 *
 * Role enforcement:
 *   - "viewer"    → reject ALL document modifications
 *   - "commenter" → allow only awareness updates (cursor/selection);
 *                    reject document content changes
 *   - "reviewer"  → allow all writes (can add redlines + comments)
 *   - "editor"    → allow all writes
 *   - null        → org member, full access — allow all writes
 *
 * Note on "commenter" role: Ideally we'd allow comment mark insertions
 * but reject text edits. However, detecting mark-only changes from raw
 * Yjs updates is brittle and error-prone. Since comment marks are just
 * anchors (the comment body is in Postgres), and the API already enforces
 * commenter permissions, blocking all document writes for commenters at
 * the WebSocket level is the safe choice. Comment marks are applied via
 * the API response flow (optimistic UI), not direct Yjs writes.
 *
 * This guard is defense-in-depth — the API layer is the primary enforcer.
 */
import { createChildLogger, LOG_EVENTS } from "@pact/logger";

const log = createChildLogger({ service: "collab", module: "guards" });

export interface WriteGuardContext {
  userId: string;
  contractId: string;
  isExternal: boolean;
  party: string;
  role: string | null;
}

export interface WriteGuardResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Determines whether a document update from the given context should be
 * allowed. Returns `{ allowed: true }` or `{ allowed: false, reason }`.
 */
export function checkWritePermission(ctx: WriteGuardContext): WriteGuardResult {
  const { role } = ctx;

  // Org members (role = null) always have full write access.
  if (role === null) {
    return { allowed: true };
  }

  // Viewers cannot modify the document at all.
  if (role === "viewer") {
    log.warn({
      event: LOG_EVENTS.COLLAB_WRITE_REJECTED,
      userId: ctx.userId,
      contractId: ctx.contractId,
      party: ctx.party,
      role,
      reason: "viewer_role_cannot_write",
    });
    return { allowed: false, reason: "viewer_role_cannot_write" };
  }

  // Commenters cannot modify document content via WebSocket.
  // Comment anchors are applied through the API flow.
  if (role === "commenter") {
    log.warn({
      event: LOG_EVENTS.COLLAB_WRITE_REJECTED,
      userId: ctx.userId,
      contractId: ctx.contractId,
      party: ctx.party,
      role,
      reason: "commenter_role_cannot_edit_document",
    });
    return { allowed: false, reason: "commenter_role_cannot_edit_document" };
  }

  // "reviewer" and "editor" roles can write freely.
  return { allowed: true };
}
