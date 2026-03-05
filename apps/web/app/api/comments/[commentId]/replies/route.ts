/**
 * POST /api/comments/[commentId]/replies — add a reply to a comment thread
 *
 * Auth: requires session + membership in the comment's contract org.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, comments, commentThreads, auditLogs, contracts, member } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { z } from "zod";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { requireSession } from "@/lib/auth-session";

type Params = { params: Promise<{ commentId: string }> };

const CreateReplySchema = z.object({
  body: z.string().min(1),
});

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest, { params }: Params) {
  const { commentId } = await params;

  const session = await requireSession().catch(() => null);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Fetch the parent comment.
  const comment = await db.query.comments.findFirst({
    where: eq(comments.id, commentId),
  });
  if (!comment) {
    return NextResponse.json({ error: "Comment not found" }, { status: 404 });
  }

  // Verify contract exists.
  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, comment.contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) {
    return NextResponse.json({ error: "Contract not found" }, { status: 404 });
  }

  // Verify caller is a member of the contract's org.
  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });
  if (!membership) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await request.json();
  const parsed = CreateReplySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const log = createChildLogger({
    commentId,
    userId: session.user.id,
    orgId: contract.orgId,
  });

  const displayName = session.user.name || session.user.email || "Unknown";

  const [reply] = await db
    .insert(commentThreads)
    .values({
      commentId,
      authorId: session.user.id,
      authorDisplayName: displayName,
      body: parsed.data.body,
    })
    .returning();

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: contract.orgId,
      userId: session.user.id,
      action: LOG_EVENTS.REPLY_CREATED,
      resourceType: "comment",
      resourceId: commentId,
      metadata: {
        contractId: comment.contractId,
        replyId: reply!.id,
      },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.REPLY_CREATED });
  }

  log.info({ event: LOG_EVENTS.REPLY_CREATED, replyId: reply!.id });

  return NextResponse.json({ reply }, { status: 201 });
}
