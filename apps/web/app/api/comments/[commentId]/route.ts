/**
 * PATCH  /api/comments/[commentId] — resolve or unresolve a comment
 * DELETE /api/comments/[commentId] — delete a comment and all its thread replies
 *
 * Auth: requires session + membership in the comment's contract org.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, comments, auditLogs, contracts, member } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { z } from "zod";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { requireSession } from "@/lib/auth-session";

type Params = { params: Promise<{ commentId: string }> };

const ResolveCommentSchema = z.object({
  resolved: z.boolean(),
});

/** Fetch comment + verify caller has access to the contract's org. */
async function resolveCommentAccess(commentId: string) {
  const session = await requireSession().catch(() => null);
  if (!session) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const comment = await db.query.comments.findFirst({
    where: eq(comments.id, commentId),
  });
  if (!comment) {
    return { error: NextResponse.json({ error: "Comment not found" }, { status: 404 }) };
  }

  // Verify the contract exists and isn't deleted.
  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, comment.contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) {
    return { error: NextResponse.json({ error: "Contract not found" }, { status: 404 }) };
  }

  // Verify caller is a member of the contract's org.
  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });
  if (!membership) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return { session, comment, contract };
}

// ─── PATCH ────────────────────────────────────────────────────────────────────

export async function PATCH(request: NextRequest, { params }: Params) {
  const { commentId } = await params;
  const result = await resolveCommentAccess(commentId);
  if ("error" in result) return result.error;

  const body = await request.json();
  const parsed = ResolveCommentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { session, comment, contract } = result;
  const log = createChildLogger({
    commentId,
    userId: session.user.id,
    orgId: contract.orgId,
  });

  const [updated] = await db
    .update(comments)
    .set(
      parsed.data.resolved
        ? { resolvedAt: new Date(), resolvedBy: session.user.id }
        : { resolvedAt: null, resolvedBy: null }
    )
    .where(eq(comments.id, commentId))
    .returning();

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: contract.orgId,
      userId: session.user.id,
      action: LOG_EVENTS.COMMENT_RESOLVED,
      resourceType: "comment",
      resourceId: commentId,
      metadata: {
        contractId: comment.contractId,
        resolved: parsed.data.resolved,
      },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.COMMENT_RESOLVED });
  }

  log.info({ event: LOG_EVENTS.COMMENT_RESOLVED, resolved: parsed.data.resolved });

  return NextResponse.json({ comment: updated });
}

// ─── DELETE ───────────────────────────────────────────────────────────────────

export async function DELETE(_request: NextRequest, { params }: Params) {
  const { commentId } = await params;
  const result = await resolveCommentAccess(commentId);
  if ("error" in result) return result.error;

  const { session, comment, contract } = result;
  const log = createChildLogger({
    commentId,
    userId: session.user.id,
    orgId: contract.orgId,
  });

  // Cascade delete handles thread replies (FK onDelete: cascade).
  await db.delete(comments).where(eq(comments.id, commentId));

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: contract.orgId,
      userId: session.user.id,
      action: LOG_EVENTS.COMMENT_DELETED,
      resourceType: "comment",
      resourceId: commentId,
      metadata: {
        contractId: comment.contractId,
        anchorMarkId: comment.anchorMarkId,
      },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.COMMENT_DELETED });
  }

  log.info({ event: LOG_EVENTS.COMMENT_DELETED });

  return NextResponse.json({ success: true });
}
