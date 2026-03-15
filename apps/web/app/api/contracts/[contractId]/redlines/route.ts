/**
 * GET  /api/contracts/[contractId]/redlines — list all redlines for a contract
 * POST /api/contracts/[contractId]/redlines — create a new redline
 *
 * Redlines are returned with their thread replies, ordered by creation date.
 *
 * Redlines themselves are visible to both parties (no visibility filtering on
 * the redline rows). Thread replies, however, are party-scoped: each reply has
 * its own visibility + party, and the API filters them so the caller only sees
 * external replies from anyone + internal replies from their own party.
 *
 * GET also computes per-redline statusLabel and availableActions based on the
 * caller's party, so the frontend renders them directly without client-side
 * party logic. This is the canonical source of truth for what a caller can do.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, redlines, redlineThreads, auditLogs, contractAccesses } from "@pact/db";
import { eq, asc, and, isNull, count, or, inArray } from "drizzle-orm";
import { CreateRedlineSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";

type Params = { params: Promise<{ contractId: string }> };

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const callerParty = context.party;

  // Redlines themselves are visible to both parties — no visibility filter.
  const allRedlines = await db.query.redlines.findMany({
    where: eq(redlines.contractId, contractId),
    orderBy: [asc(redlines.createdAt)],
  });

  // Fetch thread replies separately with party-scoped visibility filter.
  // We can't use `with: { threads }` because we need a WHERE clause on
  // the threads table to enforce visibility.
  const redlineIds = allRedlines.map((r) => r.id);

  // Thread replies are fetched separately (not via eager-load) so we can apply
  // the party-scoped visibility WHERE filter at the SQL level.
  type ThreadRow = typeof redlineThreads.$inferSelect;
  const threadsByRedlineId: Record<string, ThreadRow[]> = {};

  if (redlineIds.length > 0) {
    const threadVisibilityFilter = or(
      eq(redlineThreads.visibility, "external"),
      and(eq(redlineThreads.visibility, "internal"), eq(redlineThreads.party, callerParty))
    );

    const filteredThreads = await db
      .select()
      .from(redlineThreads)
      .where(
        and(
          inArray(redlineThreads.redlineId, redlineIds),
          threadVisibilityFilter
        )
      )
      .orderBy(asc(redlineThreads.createdAt));

    // Group threads by redlineId.
    for (const thread of filteredThreads) {
      const bucket = threadsByRedlineId[thread.redlineId] ?? [];
      bucket.push(thread);
      threadsByRedlineId[thread.redlineId] = bucket;
    }
  }

  // Check if any external users exist for this contract (affects opposite-party rules).
  // An internal-only contract (no external access rows) allows internal users to
  // accept/reject each other's redlines during the drafting phase.
  const externalUsersResult = await db
    .select({ count: count() })
    .from(contractAccesses)
    .where(
      and(
        eq(contractAccesses.contractId, contractId),
        eq(contractAccesses.isExternal, true),
        isNull(contractAccesses.revokedAt)
      )
    );
  const hasExternalUsers = (externalUsersResult[0]?.count ?? 0) > 0;

  // Compute status labels and available actions for each redline.
  // The frontend renders these directly — no party logic in the client.
  const redlinesWithStatus = allRedlines.map((redline) => {
    const isOwner =
      context.contract.createdBy === context.session.user.id;
    const isPending = redline.status === "pending";

    let statusLabel: string;
    if (redline.status === "accepted") statusLabel = "Accepted";
    else if (redline.status === "rejected") statusLabel = "Rejected";
    else if (redline.status === "withdrawn") statusLabel = "Withdrawn";
    else if (redline.party === callerParty) statusLabel = "Pending their review";
    else statusLabel = "Pending your review";

    const availableActions: ("accept" | "reject" | "withdraw")[] = [];
    if (isPending) {
      // Two modes based on whether a counterparty has been invited:
      //
      // Draft mode (no external users): relaxed — owner or any internal user
      //   can accept/reject freely during internal review.
      //
      // Negotiation mode (external users present): strict opposite-party rule —
      //   only the party that did NOT propose the redline can accept/reject it.
      //   Owner override is intentionally disabled here to prevent self-acceptance.
      const canResolve = hasExternalUsers
        ? redline.party !== callerParty
        : isOwner || callerParty === "internal";
      if (canResolve) {
        availableActions.push("accept", "reject");
      }
      // Can withdraw own redlines regardless of mode.
      if (redline.party === callerParty) {
        availableActions.push("withdraw");
      }
    }

    return {
      ...redline,
      threads: threadsByRedlineId[redline.id] ?? [],
      statusLabel,
      availableActions,
    };
  });

  return NextResponse.json({ redlines: redlinesWithStatus });
}

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  // Viewers and commenters cannot propose redlines.
  if (context.role === "viewer" || context.role === "commenter") {
    return NextResponse.json(
      { error: "Insufficient permissions to propose redlines" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = CreateRedlineSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  // party is derived server-side from context — never accepted from the client.
  const { markId, changeType, proposedText, groupId, source } = parsed.data;
  const originalText = parsed.data.originalText;
  const party = context.party;

  const log = createChildLogger({
    contractId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  const displayName =
    context.session.user.name || context.session.user.email || "Unknown";

  const [newRedline] = await db
    .insert(redlines)
    .values({
      contractId,
      markId,
      changeType,
      authorId: context.session.user.id,
      authorDisplayName: displayName,
      party,
      source,
      proposedText,
      ...(originalText !== undefined ? { originalText } : {}),
      ...(groupId ? { groupId } : {}),
    })
    .returning();

  // Audit log (non-blocking).
  try {
    await db.insert(auditLogs).values({
      orgId: context.contract.orgId,
      userId: context.session.user.id,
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
