/**
 * GET  /api/contracts/[contractId]/redlines — list all redlines for a contract
 * POST /api/contracts/[contractId]/redlines — create a new redline
 *
 * Redlines are returned with their thread replies, ordered by creation date.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, redlines, redlineThreads, auditLogs } from "@pact/db";
import { eq, asc } from "drizzle-orm";
import { CreateRedlineSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";

type Params = { params: Promise<{ contractId: string }> };

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;

  const allRedlines = await db.query.redlines.findMany({
    where: eq(redlines.contractId, contractId),
    orderBy: [asc(redlines.createdAt)],
    with: {
      threads: {
        orderBy: [asc(redlineThreads.createdAt)],
      },
    },
  });

  return NextResponse.json({ redlines: allRedlines });
}

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;

  const body = await request.json();
  const parsed = CreateRedlineSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { session, contract } = result;
  const { markId, changeType, party, proposedText } = parsed.data;
  const originalText = parsed.data.originalText;

  const log = createChildLogger({
    contractId,
    userId: session.user.id,
    orgId: contract.orgId,
  });

  const displayName = session.user.name || session.user.email || "Unknown";

  const [newRedline] = await db
    .insert(redlines)
    .values({
      contractId,
      markId,
      changeType,
      authorId: session.user.id,
      authorDisplayName: displayName,
      party,
      proposedText,
      ...(originalText !== undefined ? { originalText } : {}),
    })
    .returning();

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: contract.orgId,
      userId: session.user.id,
      action: LOG_EVENTS.REDLINE_CREATED,
      resourceType: "redline",
      resourceId: newRedline!.id,
      metadata: { contractId, changeType, party, markId },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.REDLINE_CREATED });
  }

  log.info({
    event: LOG_EVENTS.REDLINE_CREATED,
    redlineId: newRedline!.id,
    changeType,
    party,
  });

  return NextResponse.json({ redline: newRedline }, { status: 201 });
}
