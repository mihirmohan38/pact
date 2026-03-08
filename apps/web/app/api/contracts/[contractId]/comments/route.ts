/**
 * GET  /api/contracts/[contractId]/comments — list all comments for a contract
 * POST /api/contracts/[contractId]/comments — create a new comment with initial body
 *
 * Comments are returned ordered by their creation date (proxy for document
 * position — true position ordering requires mark positions from the Yjs doc
 * which isn't available server-side). The client re-sorts by mark position.
 *
 * Visibility filtering (Phase 5 — party-scoped):
 *   All sessions see:
 *     - visibility='external' comments from anyone (shared discussion)
 *     - visibility='internal' comments from their own party only
 *   This is enforced at the SQL layer — not a UI toggle — so the other
 *   party's internal comment count, IDs, and bodies are NEVER returned.
 *
 *   Thread replies are filtered with the same logic: external replies from
 *   anyone + internal replies from the caller's own party only. Threads are
 *   fetched separately (not via eager-load) to apply the WHERE filter.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, comments, commentThreads, auditLogs } from "@pact/db";
import { eq, and, asc, or, inArray } from "drizzle-orm";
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

  const callerParty = context.party;

  // Party-scoped visibility filter:
  //   Return external comments from anyone + internal comments from the caller's own party.
  const visibilityFilter = or(
    eq(comments.visibility, "external"),
    and(eq(comments.visibility, "internal"), eq(comments.party, callerParty))
  );

  const allComments = await db.query.comments.findMany({
    where: and(eq(comments.contractId, contractId), visibilityFilter),
    orderBy: [asc(comments.createdAt)],
  });

  // Fetch thread replies separately with the same party-scoped filter.
  // We can't use `with: { threads }` here because we need a WHERE clause
  // on the threads table to enforce visibility.
  const commentIds = allComments.map((c) => c.id);

  // Thread replies are fetched separately (not via eager-load) so we can apply
  // the party-scoped visibility WHERE filter at the SQL level.
  type ThreadRow = typeof commentThreads.$inferSelect;
  const threadsByCommentId: Record<string, ThreadRow[]> = {};

  if (commentIds.length > 0) {
    const threadVisibilityFilter = or(
      eq(commentThreads.visibility, "external"),
      and(eq(commentThreads.visibility, "internal"), eq(commentThreads.party, callerParty))
    );

    const filteredThreads = await db
      .select()
      .from(commentThreads)
      .where(
        and(
          inArray(commentThreads.commentId, commentIds),
          threadVisibilityFilter
        )
      )
      .orderBy(asc(commentThreads.createdAt));

    // Group threads by commentId.
    for (const thread of filteredThreads) {
      const bucket = threadsByCommentId[thread.commentId] ?? [];
      bucket.push(thread);
      threadsByCommentId[thread.commentId] = bucket;
    }
  }

  // Stitch filtered threads onto parent comments.
  const commentsWithThreads = allComments.map((comment) => ({
    ...comment,
    threads: threadsByCommentId[comment.id] ?? [],
  }));

  return NextResponse.json({ comments: commentsWithThreads });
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

  // Both parties can choose visibility freely. "internal" comments are scoped
  // to the author's party at the SQL level (GET filter: visibility='external'
  // OR (visibility='internal' AND party=$callerParty)), so data isolation is
  // enforced regardless of which party creates the comment.
  const effectiveVisibility: CommentVisibility = visibility ?? "internal";

  // Party is derived server-side — never accepted from the client.
  const party = context.party;

  // Derive display name — session.user.name may be null for some auth providers.
  const displayName =
    context.session.user.name || context.session.user.email || "Unknown";

  // Insert comment + first thread entry in a transaction.
  // The first thread entry inherits the comment's visibility and party.
  const newComment = await db.transaction(async (tx) => {
    const [comment] = await tx
      .insert(comments)
      .values({
        contractId,
        anchorMarkId,
        visibility: effectiveVisibility,
        party,
        authorId: context.session.user.id,
        authorDisplayName: displayName,
        ...(groupId !== undefined ? { groupId } : {}),
      })
      .returning();

    // The initial comment body is stored as the first thread entry.
    // It inherits the same visibility and party as the parent comment.
    await tx.insert(commentThreads).values({
      commentId: comment!.id,
      authorId: context.session.user.id,
      authorDisplayName: displayName,
      body: commentBody,
      visibility: effectiveVisibility === "group" ? "internal" : effectiveVisibility,
      party,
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
      metadata: { contractId, visibility: effectiveVisibility, anchorMarkId, party },
    });
  } catch {
    log.error({ event: "audit.write_failed", action: LOG_EVENTS.COMMENT_CREATED });
  }

  log.info({
    event: LOG_EVENTS.COMMENT_CREATED,
    commentId: newComment.id,
    visibility: effectiveVisibility,
    party,
  });

  return NextResponse.json({ comment: newComment }, { status: 201 });
}
