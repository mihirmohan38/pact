/**
 * GET  /api/contracts/[contractId]/comments — list all comments for a contract
 * POST /api/contracts/[contractId]/comments — create a new comment with initial body
 *
 * Comments are returned ordered by their creation date (proxy for document
 * position — true position ordering requires mark positions from the Yjs doc
 * which isn't available server-side). The client re-sorts by mark position.
 *
 * Visibility filtering:
 *   External sessions (counterparties) only ever see visibility='external' comments.
 *   Internal sessions (org members) see all comments regardless of visibility.
 *   This is enforced at the SQL layer — not a UI toggle — so internal comment
 *   count, IDs, and bodies are NEVER returned to counterparties.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, comments, commentThreads, auditLogs } from "@pact/db";
import { eq, and, asc } from "drizzle-orm";
import { CreateCommentSchema } from "@pact/types";
import type { CommentVisibility } from "@pact/types";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { resolveContractAccess } from "@/lib/contract-access";

type Params = { params: Promise<{ contractId: string }> };

// ─── GET ──────────────────────────────────────────────────────────────────────

export async function GET(_request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  // External sessions only see external-visibility comments.
  // Internal comment count, IDs, and bodies are NEVER returned to counterparties.
  // This is enforced at SQL level — not a UI toggle.
  const visibilityFilter = context.isExternal
    ? eq(comments.visibility, "external")
    : undefined;

  const allComments = await db.query.comments.findMany({
    where: visibilityFilter
      ? and(eq(comments.contractId, contractId), visibilityFilter)
      : eq(comments.contractId, contractId),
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
  const { context } = result;

  // Viewers cannot post comments — they have read-only access.
  if (context.role === "viewer") {
    return NextResponse.json(
      { error: "Viewers cannot post comments" },
      { status: 403 }
    );
  }

  const body = await request.json();
  const parsed = CreateCommentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid input", issues: parsed.error.issues },
      { status: 400 }
    );
  }

  const { anchorMarkId, visibility, body: commentBody } = parsed.data;
  const groupId = parsed.data.groupId;

  const log = createChildLogger({
    contractId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  // External sessions always post external-visibility comments regardless of body.
  // Internal users can choose visibility freely (passed in body, already validated).
  const effectiveVisibility: CommentVisibility = context.isExternal
    ? "external"
    : (visibility ?? "internal");

  // Derive display name — session.user.name may be null for some auth providers.
  const displayName =
    context.session.user.name || context.session.user.email || "Unknown";

  // Insert comment + first thread entry in a transaction.
  const newComment = await db.transaction(async (tx) => {
    const [comment] = await tx
      .insert(comments)
      .values({
        contractId,
        anchorMarkId,
        visibility: effectiveVisibility,
        authorId: context.session.user.id,
        authorDisplayName: displayName,
        ...(groupId !== undefined ? { groupId } : {}),
      })
      .returning();

    // The initial comment body is stored as the first thread entry.
    await tx.insert(commentThreads).values({
      commentId: comment!.id,
      authorId: context.session.user.id,
      authorDisplayName: displayName,
      body: commentBody,
    });

    return comment!;
  });

  // Audit log (non-blocking — failure doesn't fail the request).
  try {
    await db.insert(auditLogs).values({
      orgId: context.contract.orgId,
      userId: context.session.user.id,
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
