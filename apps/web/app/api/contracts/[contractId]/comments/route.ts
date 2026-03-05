/**
 * GET  /api/contracts/[contractId]/comments — list all comments for a contract
 * POST /api/contracts/[contractId]/comments — create a new comment with initial body
 *
 * Comments are returned ordered by their creation date (proxy for document
 * position — true position ordering requires mark positions from the Yjs doc
 * which isn't available server-side). The client re-sorts by mark position.
 *
 * Visibility filtering:
 *   Phase 2 is internal-only, so all comments are visibility='internal'.
 *   The SQL filter is already in place for Phase 5 (external sharing) —
 *   external users will only see visibility='external' comments.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, comments, commentThreads, auditLogs } from "@pact/db";
import { eq, asc } from "drizzle-orm";
import { CreateCommentSchema } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";

type Params = { params: Promise<{ contractId: string }> };

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;

  // Fetch all comments for this contract with their thread replies.
  // Phase 2: internal-only, so no visibility filter needed yet.
  // Phase 5 will add: AND (visibility = 'external') for external users.
  const allComments = await db.query.comments.findMany({
    where: eq(comments.contractId, contractId),
    orderBy: [asc(comments.createdAt)],
    with: {
      threads: {
        orderBy: [asc(commentThreads.createdAt)],
      },
    },
  });

  return NextResponse.json({ comments: allComments });
}

// ─── POST ─────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;

  const body = await request.json();
  const parsed = CreateCommentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { session, contract } = result;
  const { anchorMarkId, visibility, body: commentBody } = parsed.data;
  const groupId = parsed.data.groupId;

  const log = createChildLogger({
    contractId,
    userId: session.user.id,
    orgId: contract.orgId,
  });

  // Phase 2: force internal visibility. External comments come in Phase 5.
  const effectiveVisibility = "internal" as const;

  // Derive display name — session.user.name may be null for some auth providers.
  const displayName = session.user.name || session.user.email || "Unknown";

  // Insert comment + first thread entry in a transaction.
  const newComment = await db.transaction(async (tx) => {
    const [comment] = await tx
      .insert(comments)
      .values({
        contractId,
        anchorMarkId,
        visibility: effectiveVisibility,
        authorId: session.user.id,
        authorDisplayName: displayName,
        ...(groupId !== undefined ? { groupId } : {}),
      })
      .returning();

    // The initial comment body is stored as the first thread entry.
    await tx.insert(commentThreads).values({
      commentId: comment!.id,
      authorId: session.user.id,
      authorDisplayName: displayName,
      body: commentBody,
    });

    return comment!;
  });

  // Audit log (non-blocking — failure doesn't fail the request).
  try {
    await db.insert(auditLogs).values({
      orgId: contract.orgId,
      userId: session.user.id,
      action: LOG_EVENTS.COMMENT_CREATED,
      resourceType: "comment",
      resourceId: newComment.id,
      metadata: { contractId, visibility: effectiveVisibility, anchorMarkId },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.COMMENT_CREATED });
  }

  log.info({
    event: LOG_EVENTS.COMMENT_CREATED,
    commentId: newComment.id,
    visibility: effectiveVisibility,
  });

  return NextResponse.json({ comment: newComment }, { status: 201 });
}
