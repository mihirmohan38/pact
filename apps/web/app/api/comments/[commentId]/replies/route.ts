/**
 * POST /api/comments/[commentId]/replies — add a reply to a comment thread
 *
 * Auth: requires session + access to the comment's contract (via resolveContractAccess).
 *
 * Visibility enforcement:
 *   - External-visibility comments: any party with access can reply.
 *   - Internal-visibility comments: only the authoring party can reply
 *     (the other party can't see them anyway — defense in depth).
 *   - Viewers cannot reply (read-only access).
 *
 * Each reply carries its own visibility + party, allowing mixed internal/shared
 * discussion within a single thread.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, comments, commentThreads, auditLogs } from "@pact/db";
import { eq } from "drizzle-orm";
import { CreateThreadReplySchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";

type Params = { params: Promise<{ commentId: string }> };

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest, { params }: Params) {
  const { commentId } = await params;

  // Fetch the parent comment to get contractId.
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

  // Viewers cannot reply — read-only access.
  if (context.role === "viewer") {
    return NextResponse.json(
      { error: "Viewers cannot reply to comments" },
      { status: 403 }
    );
  }

  // Visibility enforcement: callers can only reply to comments they can see.
  //   - External-visibility comments: visible to both parties → anyone can reply.
  //   - Internal-visibility comments: only the authoring party can see (and reply to) them.
  if (comment.visibility === "internal" && comment.party !== context.party) {
    return NextResponse.json(
      { error: "Cannot reply to another party's internal comment" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = CreateThreadReplySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const log = createChildLogger({
    commentId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  const displayName = context.session.user.name || context.session.user.email || "Unknown";

  const [reply] = await db
    .insert(commentThreads)
    .values({
      commentId,
      authorId: context.session.user.id,
      authorDisplayName: displayName,
      body: parsed.data.body,
      visibility: parsed.data.visibility,
      party: context.party,
    })
    .returning();

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: context.contract.orgId,
      userId: context.session.user.id,
      action: LOG_EVENTS.REPLY_CREATED,
      resourceType: "comment",
      resourceId: commentId,
      metadata: {
        contractId: comment.contractId,
        replyId: reply!.id,
        visibility: parsed.data.visibility,
        party: context.party,
      },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.REPLY_CREATED });
  }

  log.info({ event: LOG_EVENTS.REPLY_CREATED, replyId: reply!.id });

  return NextResponse.json({ reply }, { status: 201 });
}
