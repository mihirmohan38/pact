/**
 * PATCH /api/redlines/[redlineId] — accept, reject, withdraw, or update a redline.
 *
 * Opposite-party enforcement: accept/reject can only be done by the party that
 * did NOT propose the redline. Withdraw can only be done by the proposing party.
 * See apps/web/lib/enforce-opposite-party.ts for the full rule set.
 *
 * BACKLOG (Phase 7): When apps/worker is deployed, this endpoint should enqueue
 * pg-boss jobs for:
 *   - extract-negotiation-record (accepted/rejected redlines → AI memory)
 *   - send-email (notify counterparty of accept/reject via redline-responded template)
 */
import { NextRequest, NextResponse } from "next/server";
import { db, redlines, contractAccesses, auditLogs } from "@pact/db";
import { eq, and, isNull, count } from "drizzle-orm";
import { ResolveRedlineSchema, UpdateRedlineTextSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";
import { enforceOppositeParty } from "@/lib/enforce-opposite-party";

type Params = { params: Promise<{ redlineId: string }> };

/**
 * DELETE /api/redlines/[redlineId] — remove a pending redline entirely.
 *
 * Used when backspace removes all inserted text in suggestion mode, making
 * the insertion redline empty. Only pending redlines can be deleted, and
 * only by the author who created them.
 */
export async function DELETE(_request: NextRequest, { params }: Params) {
  const { redlineId } = await params;

  const redline = await db.query.redlines.findFirst({
    where: eq(redlines.id, redlineId),
  });
  if (!redline) {
    return NextResponse.json({ error: "Redline not found" }, { status: 404 });
  }

  const accessResult = await resolveContractAccess(redline.contractId);
  if ("error" in accessResult) return accessResult.error;
  const { context } = accessResult;

  if (redline.status !== "pending") {
    return NextResponse.json({ error: "Redline already resolved" }, { status: 409 });
  }

  // Only the author can delete their own pending redline.
  if (redline.authorId !== context.session.user.id) {
    return NextResponse.json({ error: "Only the author can delete a pending redline" }, { status: 403 });
  }

  await db.delete(redlines).where(eq(redlines.id, redlineId));

  const log = createChildLogger({
    redlineId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });
  log.info({ event: "redline.deleted", redlineId });

  return NextResponse.json({ success: true });
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const { redlineId } = await params;

  // Fetch the redline first to get contractId for resolveContractAccess.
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

  const body = await request.json();
  const resolveParsed = ResolveRedlineSchema.safeParse(body);
  const textParsed = UpdateRedlineTextSchema.safeParse(body);

  if (!resolveParsed.success && !textParsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: resolveParsed.error?.issues },
      { status: 400 }
    );
  }

  const log = createChildLogger({
    redlineId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  // ── Text update (deletion/insertion run extension) ──────────────────
  if (textParsed.success) {
    if (redline.status !== "pending") {
      return NextResponse.json({ error: "Redline already resolved" }, { status: 409 });
    }
    const { originalText, proposedText } = textParsed.data;
    const setFields: { proposedText: string; originalText?: string } = { proposedText };
    if (originalText !== undefined) {
      setFields.originalText = originalText;
    }
    const [updated] = await db
      .update(redlines)
      .set(setFields)
      .where(eq(redlines.id, redlineId))
      .returning();
    log.info({ event: "redline.text_updated", redlineId });
    return NextResponse.json({ redline: updated });
  }

  // ── Resolve (accept / reject / withdraw) ─────────────────────────────
  const { status } = resolveParsed.data!;

  if (redline.status !== "pending") {
    return NextResponse.json({ error: "Redline already resolved" }, { status: 409 });
  }

  // Check how many external users exist for this contract.
  // This determines whether the internal-only drafting exception applies.
  const externalCountResult = await db
    .select({ count: count() })
    .from(contractAccesses)
    .where(
      and(
        eq(contractAccesses.contractId, redline.contractId),
        eq(contractAccesses.isExternal, true),
        isNull(contractAccesses.revokedAt)
      )
    );
  const hasExternalUsers = (externalCountResult[0]?.count ?? 0) > 0;

  const isContractOwner =
    context.contract.createdBy === context.session.user.id;

  const enforcement = enforceOppositeParty({
    redlineParty: redline.party as "internal" | "counterparty",
    callerParty: context.party,
    isContractOwner,
    hasExternalUsers,
    action: status === "withdrawn" ? "withdraw" : (status as "accept" | "reject"),
  });

  if (!enforcement.allowed) {
    return NextResponse.json({ error: enforcement.reason }, { status: 403 });
  }

  const [updated] = await db
    .update(redlines)
    .set({
      status,
      resolvedBy: context.session.user.id,
      resolvedAt: new Date(),
    })
    .where(eq(redlines.id, redlineId))
    .returning();

  // Determine audit action.
  const action =
    status === "accepted"
      ? LOG_EVENTS.REDLINE_ACCEPTED
      : status === "rejected"
      ? LOG_EVENTS.REDLINE_REJECTED
      : LOG_EVENTS.REDLINE_WITHDRAWN;

  // Audit log (non-blocking — failure does not fail the request).
  try {
    await db.insert(auditLogs).values({
      orgId: context.contract.orgId,
      userId: context.session.user.id,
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
