/**
 * POST /api/redlines/[redlineId]/replies — add a reply to a redline thread
 *
 * Auth: requires session + access to the redline's contract (via resolveContractAccess).
 *
 * All parties can see all redlines (redlines don't have visibility filtering),
 * so any user with access can reply. Viewers cannot reply (read-only access).
 *
 * Each reply carries its own visibility + party, allowing mixed internal/shared
 * discussion within a single redline thread.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, redlines, redlineThreads, auditLogs } from "@pact/db";
import { eq } from "drizzle-orm";
import { CreateThreadReplySchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";

type Params = { params: Promise<{ redlineId: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const { redlineId } = await params;

  // Fetch the parent redline to get contractId.
  const redline = await db.query.redlines.findFirst({
    where: eq(redlines.id, redlineId),
  });
  if (!redline) {
    return NextResponse.json({ error: "Redline not found" }, { status: 404 });
  }

  // Resolve access using the shared helper.
  const accessResult = await resolveContractAccess(redline.contractId);
  if ("error" in accessResult) return accessResult.error;
  const { context } = accessResult;

  // Viewers cannot reply — read-only access.
  if (context.role === "viewer") {
    return NextResponse.json(
      { error: "Viewers cannot reply to redlines" },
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
    redlineId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  const displayName = context.session.user.name || context.session.user.email || "Unknown";

  const [reply] = await db
    .insert(redlineThreads)
    .values({
      redlineId,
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
      action: LOG_EVENTS.REDLINE_REPLY_CREATED,
      resourceType: "redline",
      resourceId: redlineId,
      metadata: {
        contractId: redline.contractId,
        replyId: reply!.id,
        visibility: parsed.data.visibility,
        party: context.party,
      },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.REDLINE_REPLY_CREATED });
  }

  log.info({ event: LOG_EVENTS.REDLINE_REPLY_CREATED, replyId: reply!.id });

  return NextResponse.json({ reply }, { status: 201 });
}
