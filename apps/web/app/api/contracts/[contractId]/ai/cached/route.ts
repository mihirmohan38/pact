/**
 * GET /api/contracts/[contractId]/ai/cached
 *
 * Returns cached AI analysis results for the current document version.
 * Does NOT trigger new analysis — returns only what's already cached.
 *
 * Used on page load to restore AI triage badges without re-running Claude.
 * If no cached results exist (document changed, or never analyzed), returns
 * an empty results array — the frontend shows the "AI Review" button.
 *
 * Query params:
 *   ?includeAnchors=true — recompute and return the ¶ anchor map for review
 *   findings. Only adds cost (~5ms extraction) when the user opens the AI
 *   Review tab, not on every page load.
 *
 * Pipeline:
 *   1. Auth via resolveContractAccess.
 *   2. Fetch Yjs binary → compute docVersion hash.
 *   3. Look up cached results for the current docVersion + party.
 *   4. If includeAnchors and review results are cached, recompute anchorMap.
 *   5. Return whatever is cached (may be empty).
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contractDocuments, redlines, comments, commentThreads } from "@pact/db";
import { eq, asc, and, or, inArray } from "drizzle-orm";
import * as Y from "yjs";
import { yDocToProsemirrorJSON } from "@tiptap/y-tiptap";
import type { JSONContent } from "@tiptap/core";
import { resolveContractAccess } from "@/lib/contract-access";
import { computeDocVersion, computeTextHash } from "@/lib/ai/hash";
import { getCachedAnalyses } from "@/lib/ai/cache";
import { extractForAi } from "@/lib/ai/extract";
import type { ExtractionContext, RedlineRow, CommentRow } from "@/lib/ai/extract";
import { AI_FEATURE_TYPES } from "@pact/db";
import type { AiFeatureType } from "@pact/db";

type Params = { params: Promise<{ contractId: string }> };

export async function GET(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const includeAnchors = request.nextUrl.searchParams.get("includeAnchors") === "true";

  // Fetch the stored Yjs binary state.
  const docRow = await db.query.contractDocuments.findFirst({
    where: eq(contractDocuments.contractId, contractId),
  });
  if (!docRow) {
    return NextResponse.json({ docVersion: null, results: [] });
  }

  // Hydrate Y.Doc → ProseMirror JSON → compute content hash.
  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, docRow.ydoc);
  const tiptapJson = yDocToProsemirrorJSON(ydoc, "default") as JSONContent;
  ydoc.destroy();

  const allRedlines = await db.query.redlines.findMany({
    where: eq(redlines.contractId, contractId),
    orderBy: [asc(redlines.createdAt)],
  });

  const redlineStates = allRedlines.map((r) => ({
    id: r.id,
    status: r.status,
  }));
  const docVersion = computeDocVersion(tiptapJson, redlineStates);
  const textHash = computeTextHash(tiptapJson, redlineStates);

  // TODO: Remove debug logging after batch API investigation
  console.log("[DEBUG /ai/cached]", {
    contractId,
    docVersion,
    textHash,
    party: context.party,
    redlineCount: redlineStates.length,
  });

  // Look up all cached features for this docVersion + party.
  // Pass textHash for staleness fallback: if exact docVersion misses,
  // getCachedAnalyses falls back to the latest result and compares textHash
  // to determine if content actually changed or just Yjs internals.
  const allFeatures = AI_FEATURE_TYPES as unknown as AiFeatureType[];
  const cached = await getCachedAnalyses(
    contractId,
    docVersion,
    [...allFeatures],
    context.party,
    textHash,
  );

  // TODO: Remove debug logging after batch API investigation
  console.log("[DEBUG /ai/cached] cached features:", [...cached.keys()], "count:", cached.size);

  const results = [...cached.entries()].map(([feature, analysis]) => ({
    feature,
    analysisId: analysis.id,
    result: analysis.result,
    model: analysis.model,
    inputTokens: analysis.inputTokens,
    outputTokens: analysis.outputTokens,
    durationMs: analysis.durationMs,
    cached: true,
    stale: analysis.stale,
    createdAt: analysis.createdAt?.toISOString() ?? null,
    findingActions: analysis.findingActions ?? null,
  }));

  // Lazy anchor map — only recompute when explicitly requested AND review
  // results are cached. This avoids the Yjs + extraction cost on every page load.
  let anchorMap: Record<string, unknown> | undefined;
  if (includeAnchors && cached.has("review")) {
    const callerParty = context.party;

    // Fetch comments for extraction context
    const commentVisibilityFilter = or(
      eq(comments.visibility, "external"),
      and(eq(comments.visibility, "internal"), eq(comments.party, callerParty)),
    );
    const allComments = await db.query.comments.findMany({
      where: and(eq(comments.contractId, contractId), commentVisibilityFilter),
      orderBy: [asc(comments.createdAt)],
    });

    const commentIds = allComments.map((c) => c.id);
    const firstThreadByCommentId = new Map<string, string>();
    if (commentIds.length > 0) {
      const threadVisibilityFilter = or(
        eq(commentThreads.visibility, "external"),
        and(eq(commentThreads.visibility, "internal"), eq(commentThreads.party, callerParty)),
      );
      const threads = await db
        .select()
        .from(commentThreads)
        .where(and(inArray(commentThreads.commentId, commentIds), threadVisibilityFilter))
        .orderBy(asc(commentThreads.createdAt));
      for (const thread of threads) {
        if (!firstThreadByCommentId.has(thread.commentId)) {
          firstThreadByCommentId.set(thread.commentId, thread.body);
        }
      }
    }

    const redlineRows: RedlineRow[] = allRedlines.map((r) => ({
      id: r.id,
      markId: r.markId,
      changeType: r.changeType as "insert" | "delete" | "modify",
      authorDisplayName: r.authorDisplayName,
      party: r.party,
      status: r.status,
      originalText: r.originalText,
      proposedText: r.proposedText,
    }));
    const commentRows: CommentRow[] = allComments
      .filter((c) => firstThreadByCommentId.has(c.id))
      .map((c) => ({
        id: c.id,
        anchorMarkId: c.anchorMarkId,
        authorDisplayName: c.authorDisplayName,
        party: c.party,
        visibility: c.visibility,
        body: firstThreadByCommentId.get(c.id)!,
        resolvedAt: c.resolvedAt,
      }));

    const ctx: ExtractionContext = {
      redlines: redlineRows,
      comments: commentRows,
      callerParty,
      contractType: (context.contract.contractType as string | null) ?? null,
    };

    const { anchorMap: recomputed } = extractForAi(tiptapJson, ctx);
    anchorMap = recomputed;
  }

  return NextResponse.json({
    docVersion,
    results,
    ...(anchorMap ? { anchorMap } : {}),
  });
}
