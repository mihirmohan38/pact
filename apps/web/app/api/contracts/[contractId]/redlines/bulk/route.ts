/**
 * POST /api/contracts/[contractId]/redlines/bulk — bulk accept or reject redlines
 *
 * Accepts a list of redline IDs (or omit to target ALL pending redlines for the
 * contract). Each redline is checked against enforceOppositeParty — those that
 * pass are resolved; those that fail are skipped with a reason.
 *
 * Auth: requires session + access to the contract (via resolveContractAccess).
 *
 * Response shape:
 *   { resolved: string[], skipped: Array<{ id: string, reason: string }> }
 */
import { NextRequest, NextResponse } from "next/server";
import { db, redlines, contractAccesses, auditLogs } from "@pact/db";
import { eq, and, isNull, count, inArray } from "drizzle-orm";
import { BulkRedlineActionSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";
import { enforceOppositeParty } from "@/lib/enforce-opposite-party";

type Params = { params: Promise<{ contractId: string }> };

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const body = await request.json();
  const parsed = BulkRedlineActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { action, redlineIds } = parsed.data;

  const log = createChildLogger({
    contractId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  // Fetch the target redlines — either the specific IDs or all pending for this contract.
  let targetRedlines;
  if (redlineIds && redlineIds.length > 0) {
    targetRedlines = await db.query.redlines.findMany({
      where: and(
        eq(redlines.contractId, contractId),
        eq(redlines.status, "pending"),
        inArray(redlines.id, redlineIds)
      ),
    });
  } else {
    targetRedlines = await db.query.redlines.findMany({
      where: and(
        eq(redlines.contractId, contractId),
        eq(redlines.status, "pending")
      ),
    });
  }

  if (targetRedlines.length === 0) {
    return NextResponse.json({ resolved: [], skipped: [] });
  }

  // Check if any external users exist for this contract (affects opposite-party rules).
  const externalCountResult = await db
    .select({ count: count() })
    .from(contractAccesses)
    .where(
      and(
        eq(contractAccesses.contractId, contractId),
        eq(contractAccesses.isExternal, true),
        isNull(contractAccesses.revokedAt)
      )
    );
  const hasExternalUsers = (externalCountResult[0]?.count ?? 0) > 0;

  const isContractOwner =
    context.contract.createdBy === context.session.user.id;

  // Check each redline against enforceOppositeParty.
  const resolvableIds: string[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];

  for (const redline of targetRedlines) {
    const enforcement = enforceOppositeParty({
      redlineParty: redline.party as "internal" | "counterparty",
      callerParty: context.party,
      isContractOwner,
      hasExternalUsers,
      action: action as "accept" | "reject",
    });

    if (enforcement.allowed) {
      resolvableIds.push(redline.id);
    } else {
      skipped.push({ id: redline.id, reason: enforcement.reason });
    }
  }

  // Batch update all resolvable redlines.
  if (resolvableIds.length > 0) {
    const status = action === "accept" ? "accepted" : "rejected";

    await db
      .update(redlines)
      .set({
        status,
        resolvedBy: context.session.user.id,
        resolvedAt: new Date(),
      })
      .where(inArray(redlines.id, resolvableIds));

    // Audit log (non-blocking).
    const auditAction = action === "accept"
      ? LOG_EVENTS.REDLINE_BULK_ACCEPTED
      : LOG_EVENTS.REDLINE_BULK_REJECTED;

    try {
      await db.insert(auditLogs).values({
        orgId: context.contract.orgId,
        userId: context.session.user.id,
        action: auditAction,
        resourceType: "redline",
        resourceId: contractId,
        metadata: {
          contractId,
          resolvedCount: resolvableIds.length,
          skippedCount: skipped.length,
          redlineIds: resolvableIds,
        },
      });
    } catch {
      log.error({ event: "audit.write_failed", action: auditAction });
    }

    log.info({
      event: auditAction,
      resolvedCount: resolvableIds.length,
      skippedCount: skipped.length,
    });
  }

  return NextResponse.json({
    resolved: resolvableIds,
    skipped,
  });
}
