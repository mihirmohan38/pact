/**
 * POST /api/redlines/[redlineId]/replies — add a reply to a redline thread
 *
 * Auth: requires session + membership in the redline's contract org.
 * Same pattern as /api/comments/[commentId]/replies.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, redlines, redlineThreads, auditLogs, contracts, member } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { z } from "zod";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { requireSession } from "@/lib/auth-session";

type Params = { params: Promise<{ redlineId: string }> };

const CreateReplySchema = z.object({
  body: z.string().min(1),
});

export async function POST(request: NextRequest, { params }: Params) {
  const { redlineId } = await params;

  const session = await requireSession().catch(() => null);
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const redline = await db.query.redlines.findFirst({
    where: eq(redlines.id, redlineId),
  });
  if (!redline) {
    return NextResponse.json({ error: "Redline not found" }, { status: 404 });
  }

  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, redline.contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) {
    return NextResponse.json({ error: "Contract not found" }, { status: 404 });
  }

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
    redlineId,
    userId: session.user.id,
    orgId: contract.orgId,
  });

  const displayName = session.user.name || session.user.email || "Unknown";

  const [reply] = await db
    .insert(redlineThreads)
    .values({
      redlineId,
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
      action: LOG_EVENTS.REDLINE_REPLY_CREATED,
      resourceType: "redline",
      resourceId: redlineId,
      metadata: {
        contractId: redline.contractId,
        replyId: reply!.id,
      },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.REDLINE_REPLY_CREATED });
  }

  log.info({ event: LOG_EVENTS.REDLINE_REPLY_CREATED, replyId: reply!.id });

  return NextResponse.json({ reply }, { status: 201 });
}
