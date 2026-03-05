/**
 * PATCH /api/redlines/[redlineId] — accept or reject a redline
 *
 * Sets status to 'accepted' or 'rejected', records who resolved it and when.
 * All resolutions are audited.
 *
 * BACKLOG: When apps/worker is deployed (Phase 7), this endpoint should also
 * enqueue `extract-negotiation-record` and `index-clause-embedding` pg-boss
 * jobs so the AI memory engine captures the resolution.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, redlines, contracts, member, auditLogs } from "@pact/db";
import { eq, and, isNull } from "drizzle-orm";
import { ResolveRedlineSchema, UpdateRedlineTextSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { requireSession } from "@/lib/auth-session";

type Params = { params: Promise<{ redlineId: string }> };

/** Fetch redline + verify caller has access to the contract's org. */
async function resolveRedlineAccess(redlineId: string) {
  const session = await requireSession().catch(() => null);
  if (!session) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }

  const redline = await db.query.redlines.findFirst({
    where: eq(redlines.id, redlineId),
  });
  if (!redline) {
    return { error: NextResponse.json({ error: "Redline not found" }, { status: 404 }) };
  }

  const contract = await db.query.contracts.findFirst({
    where: and(eq(contracts.id, redline.contractId), isNull(contracts.deletedAt)),
  });
  if (!contract) {
    return { error: NextResponse.json({ error: "Contract not found" }, { status: 404 }) };
  }

  const membership = await db.query.member.findFirst({
    where: and(
      eq(member.organizationId, contract.orgId),
      eq(member.userId, session.user.id)
    ),
  });
  if (!membership) {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }

  return { session, redline, contract };
}

// ─── PATCH ────────────────────────────────────────────────────────────────────

export async function PATCH(request: NextRequest, { params }: Params) {
  const { redlineId } = await params;
  const result = await resolveRedlineAccess(redlineId);
  if ("error" in result) return result.error;

  const body = await request.json();

  // Determine operation: resolve (status change) vs text update (extend deletion run).
  const resolveParsed = ResolveRedlineSchema.safeParse(body);
  const textParsed = UpdateRedlineTextSchema.safeParse(body);

  if (!resolveParsed.success && !textParsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: resolveParsed.error.issues },
      { status: 400 }
    );
  }

  const { session, redline, contract } = result;

  if (redline.status !== "pending") {
    return NextResponse.json(
      { error: "Redline already resolved" },
      { status: 409 }
    );
  }

  const log = createChildLogger({
    redlineId,
    userId: session.user.id,
    orgId: contract.orgId,
  });

  // ── Text update (deletion run extension) ──────────────────────────────
  if (textParsed.success) {
    const { originalText, proposedText } = textParsed.data;
    const [updated] = await db
      .update(redlines)
      .set({ originalText, proposedText })
      .where(eq(redlines.id, redlineId))
      .returning();
    log.info({ event: "redline.text_updated", redlineId });
    return NextResponse.json({ redline: updated });
  }

  // ── Resolve (accept / reject) ─────────────────────────────────────────
  const { status } = resolveParsed.data!;

  const [updated] = await db
    .update(redlines)
    .set({
      status,
      resolvedBy: session.user.id,
      resolvedAt: new Date(),
    })
    .where(eq(redlines.id, redlineId))
    .returning();

  const action =
    status === "accepted"
      ? LOG_EVENTS.REDLINE_ACCEPTED
      : LOG_EVENTS.REDLINE_REJECTED;

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: contract.orgId,
      userId: session.user.id,
      action,
      resourceType: "redline",
      resourceId: redlineId,
      metadata: {
        contractId: redline.contractId,
        changeType: redline.changeType,
        party: redline.party,
        status,
      },
    });
  } catch {
    log.error({ event: "audit.write_failed", action });
  }

  log.info({ event: action, status });

  return NextResponse.json({ redline: updated });
}
