/**
 * PATCH  /api/comments/[commentId] — resolve or unresolve a comment
 * DELETE /api/comments/[commentId] — delete a comment and all its thread replies
 *
 * Auth: requires session + access to the comment's contract (via resolveContractAccess).
 *
 * Visibility enforcement:
 *   PATCH (resolve/unresolve):
 *     - External-visibility comments can be resolved by either party.
 *     - Internal-visibility comments can only be resolved by the authoring party.
 *   DELETE:
 *     - Only the comment author can delete their own comment.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, comments, auditLogs } from "@pact/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";

type Params = { params: Promise<{ commentId: string }> };

const ResolveCommentSchema = z.object({
  resolved: z.boolean(),
});

// ─── PATCH ────────────────────────────────────────────────────────────────────

export async function PATCH(request: NextRequest, { params }: Params) {
  const { commentId } = await params;

  // Fetch the comment first to get contractId.
  const comment = await db.query.comments.findFirst({
    where: eq(comments.id, commentId),
  });
  if (!comment) {
    return NextResponse.json({ error: "Comment not found" }, { status: 404 });
  }

  // Resolve access using the shared helper.
  const accessResult = await resolveContractAccess(comment.contractId);
  if ("error" in accessResult) return accessResult.error;
  const { context } = accessResult;

  const body = await request.json();
  const parsed = ResolveCommentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // Visibility enforcement:
  //   - External-visibility comments: either party can resolve.
  //   - Internal-visibility comments: only the authoring party can resolve.
  if (comment.visibility === "internal" && comment.party !== context.party) {
    return NextResponse.json(
      { error: "Cannot resolve another party's internal comment" },
      { status: 403 }
    );
  }

  const log = createChildLogger({
    commentId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  const [updated] = await db
    .update(comments)
    .set(
      parsed.data.resolved
        ? { resolvedAt: new Date(), resolvedBy: context.session.user.id }
        : { resolvedAt: null, resolvedBy: null }
    )
    .where(eq(comments.id, commentId))
    .returning();

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: context.contract.orgId,
      userId: context.session.user.id,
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

  // Fetch the comment first to get contractId.
  const comment = await db.query.comments.findFirst({
    where: eq(comments.id, commentId),
  });
  if (!comment) {
    return NextResponse.json({ error: "Comment not found" }, { status: 404 });
  }

  // Resolve access using the shared helper.
  const accessResult = await resolveContractAccess(comment.contractId);
  if ("error" in accessResult) return accessResult.error;
  const { context } = accessResult;

  // Only the comment author can delete their own comment.
  if (comment.authorId !== context.session.user.id) {
    return NextResponse.json(
      { error: "Only the comment author can delete this comment" },
      { status: 403 }
    );
  }

  const log = createChildLogger({
    commentId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  // Cascade delete handles thread replies (FK onDelete: cascade).
  await db.delete(comments).where(eq(comments.id, commentId));

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: context.contract.orgId,
      userId: context.session.user.id,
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
