/**
 * GET /api/ai/jobs/[jobId]
 *
 * Polling endpoint for background AI analysis jobs. The client calls this
 * every 10 seconds while waiting for batch results.
 *
 * On each poll, if the job is still pending/processing, the endpoint checks
 * Anthropic's batch status. When the batch has ended, it fetches results,
 * validates them, caches them in contract_ai_analyses, and updates the job
 * row with latency metrics.
 *
 * This "lazy polling" design means:
 *   - No background poller process needed (no cron, no worker)
 *   - Zero cost when no one is waiting (no polling if tab is closed)
 *   - Self-healing: transient Anthropic errors don't kill the job
 *
 * Auth: The job's contractId determines access via resolveContractAccess().
 */

import { NextRequest, NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { db, aiJobs } from "@pact/db";
import { eq, and, inArray } from "drizzle-orm";
import type { AiFeatureType } from "@pact/db";
import type { RedlineParty } from "@pact/types";
import { resolveContractAccess } from "@/lib/contract-access";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { getCachedAnalyses, cacheAnalysis } from "@/lib/ai/cache";
import { aiResultSchemas, aiJsonSchemas, aiStructuredOutputTransforms } from "@/lib/ai/schemas";
import { extractForAi } from "@/lib/ai/extract";
import type { ExtractionContext, RedlineRow, CommentRow } from "@/lib/ai/extract";
import { db as dbClient, contractDocuments, redlines, comments, commentThreads } from "@pact/db";
import { asc, or } from "drizzle-orm";
import * as Y from "yjs";
import { yDocToProsemirrorJSON } from "@tiptap/y-tiptap";
import type { JSONContent } from "@tiptap/core";

type Params = { params: Promise<{ jobId: string }> };

// 25 minutes — if a job has been pending this long, warn the user.
const STALE_WARNING_MS = 25 * 60 * 1000;

export async function GET(request: NextRequest, { params }: Params) {
  const { jobId } = await params;

  // ── Look up job ────────────────────────────────────────────────────────────

  const job = await db.query.aiJobs.findFirst({
    where: eq(aiJobs.id, jobId),
  });
  if (!job) {
    return NextResponse.json({ error: "Job not found" }, { status: 404 });
  }

  // ── Auth: verify caller has access to this contract ────────────────────────

  const result = await resolveContractAccess(job.contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  const log = createChildLogger({
    contractId: job.contractId,
    userId: context.session.user.id,
    jobId,
  });

  // ── Terminal states — return immediately ────────────────────────────────────

  if (job.status === "complete") {
    const cached = await getCachedAnalyses(
      job.contractId,
      job.docVersion,
      job.features as AiFeatureType[],
      job.party as RedlineParty,
    );
    const results = formatCachedResults(cached);

    const anchorMap = await recomputeAnchorMap(
      job.contractId,
      job.features as AiFeatureType[],
      job.party as RedlineParty,
      context,
    );

    return NextResponse.json({
      status: "complete",
      docVersion: job.docVersion,
      results,
      errors: job.featureErrors ?? [],
      ...(anchorMap ? { anchorMap } : {}),
      _timing: {
        wallClockMs: job.wallClockMs,
        anthropicProcessingMs: job.anthropicProcessingMs,
      },
    });
  }

  if (job.status === "failed" || job.status === "expired") {
    return NextResponse.json({
      status: "failed",
      error: job.error ?? "Analysis failed",
      errors: job.featureErrors ?? [],
    });
  }

  // ── Stale check ────────────────────────────────────────────────────────────

  const isStale = Date.now() - job.createdAt.getTime() > STALE_WARNING_MS;

  // ── Verify batch ID exists ─────────────────────────────────────────────────

  if (!job.anthropicBatchId) {
    return NextResponse.json({
      status: "failed",
      error: "Job has no batch ID — dispatch may have failed",
    });
  }

  // ── Check Anthropic batch status ───────────────────────────────────────────

  const anthropic = new Anthropic();

  try {
    const batch = await anthropic.messages.batches.retrieve(job.anthropicBatchId);

    // Still processing — return current status.
    if (batch.processing_status !== "ended") {
      // Update status to "processing" if Anthropic has started.
      if (job.status === "pending" && batch.request_counts.processing > 0) {
        await db.update(aiJobs).set({
          status: "processing",
          updatedAt: new Date(),
        }).where(eq(aiJobs.id, jobId));
      }

      return NextResponse.json({
        status: job.status === "pending" && batch.request_counts.processing > 0
          ? "processing"
          : job.status,
        ...(isStale ? { warning: "Analysis is taking longer than usual" } : {}),
      });
    }

    // ── Batch ended — check for expiry / cancellation ──────────────────────

    if (batch.request_counts.expired > 0) {
      await db.update(aiJobs).set({
        status: "expired",
        error: "Analysis expired — Anthropic did not process it in time. Please try again.",
        wallClockMs: Date.now() - job.createdAt.getTime(),
        anthropicEndedAt: batch.ended_at ? new Date(batch.ended_at) : null,
        completedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(aiJobs.id, jobId));

      log.warn({
        event: LOG_EVENTS.AI_BATCH_FAILED,
        batchId: job.anthropicBatchId,
        reason: "expired",
        wallClockMs: Date.now() - job.createdAt.getTime(),
      });

      return NextResponse.json({
        status: "failed",
        error: "Analysis expired. Please try again.",
      });
    }

    // ── Fetch results (JSONL stream — for batch of 1, just one result) ─────

    let resultMessage: Anthropic.Message | null = null;
    let resultError: string | null = null;

    for await (const entry of await anthropic.messages.batches.results(job.anthropicBatchId)) {
      if (entry.result.type === "succeeded") {
        resultMessage = entry.result.message;
      } else if (entry.result.type === "errored") {
        resultError = (entry.result as { error?: { message?: string } }).error?.message ?? "Claude API error";
      } else if (entry.result.type === "canceled") {
        resultError = "Batch was canceled";
      } else if (entry.result.type === "expired") {
        resultError = "Request expired within the batch";
      }
    }

    if (!resultMessage) {
      await db.update(aiJobs).set({
        status: "failed",
        error: resultError ?? "No result returned from batch",
        wallClockMs: Date.now() - job.createdAt.getTime(),
        completedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(aiJobs.id, jobId));

      log.error({
        event: LOG_EVENTS.AI_BATCH_FAILED,
        batchId: job.anthropicBatchId,
        error: resultError ?? "No result",
        wallClockMs: Date.now() - job.createdAt.getTime(),
      });

      return NextResponse.json({
        status: "failed",
        error: resultError ?? "Analysis failed. Please try again.",
      });
    }

    // ── Parse and validate the result ──────────────────────────────────────

    const textBlocks = resultMessage.content.filter((b) => b.type === "text");
    const text = textBlocks.map((b) => (b as { type: "text"; text: string }).text).join("");

    if (resultMessage.stop_reason === "max_tokens") {
      await db.update(aiJobs).set({
        status: "failed",
        error: "Analysis was truncated — document may be too complex. Try simplifying tracked changes.",
        wallClockMs: Date.now() - job.createdAt.getTime(),
        completedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(aiJobs.id, jobId));

      return NextResponse.json({
        status: "failed",
        error: "Analysis was truncated. Try accepting or rejecting some tracked changes to simplify the document.",
      });
    }

    // Parse JSON (grammar-constrained by structured output — should always succeed).
    const rawJson = JSON.parse(text);

    // Process each feature in the batch (currently only "review").
    for (const feature of job.features as AiFeatureType[]) {
      const transform = aiStructuredOutputTransforms[feature as keyof typeof aiStructuredOutputTransforms];
      const json = transform ? transform(rawJson) : rawJson;

      // Zod validation (defense-in-depth).
      const schema = aiResultSchemas[feature];
      const parseResult = schema.safeParse(json);
      const validatedResult = parseResult.success ? parseResult.data : json;

      if (!parseResult.success) {
        console.error(
          `[ai/jobs] Zod validation failed on batch result for ${feature}. ` +
          `Errors: ${parseResult.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ")}`
        );
      }

      // Cache the result.
      await cacheAnalysis(
        job.contractId,
        job.docVersion,
        job.party as RedlineParty,
        {
          feature,
          result: validatedResult,
          model: resultMessage.model,
          inputTokens: resultMessage.usage.input_tokens,
          outputTokens: resultMessage.usage.output_tokens,
          durationMs: Date.now() - job.createdAt.getTime(),
          triggeredBy: job.triggeredBy,
          textHash: job.textHash,
        },
      );
    }

    // ── Update job with latency metrics ──────────────────────────────────

    const now = new Date();
    const wallClockMs = now.getTime() - job.createdAt.getTime();
    const anthropicProcessingMs =
      batch.ended_at && batch.created_at
        ? new Date(batch.ended_at).getTime() - new Date(batch.created_at).getTime()
        : null;

    await db.update(aiJobs).set({
      status: "complete",
      wallClockMs,
      anthropicProcessingMs,
      inputTokens: resultMessage.usage.input_tokens,
      outputTokens: resultMessage.usage.output_tokens,
      anthropicEndedAt: batch.ended_at ? new Date(batch.ended_at) : null,
      completedAt: now,
      updatedAt: now,
    }).where(eq(aiJobs.id, jobId));

    log.info({
      event: LOG_EVENTS.AI_BATCH_COMPLETED,
      batchId: job.anthropicBatchId,
      wallClockMs,
      anthropicProcessingMs,
      inputTokens: resultMessage.usage.input_tokens,
      outputTokens: resultMessage.usage.output_tokens,
    });

    // ── Return results ───────────────────────────────────────────────────

    const cached = await getCachedAnalyses(
      job.contractId,
      job.docVersion,
      job.features as AiFeatureType[],
      job.party as RedlineParty,
    );
    const results = formatCachedResults(cached);

    const anchorMap = await recomputeAnchorMap(
      job.contractId,
      job.features as AiFeatureType[],
      job.party as RedlineParty,
      context,
    );

    return NextResponse.json({
      status: "complete",
      docVersion: job.docVersion,
      results,
      errors: job.featureErrors ?? [],
      ...(anchorMap ? { anchorMap } : {}),
      _timing: { wallClockMs, anthropicProcessingMs },
    });
  } catch (err) {
    // Anthropic API error during status check — don't fail the job,
    // just return current status. Next poll will retry.
    log.error({
      event: LOG_EVENTS.AI_BATCH_POLL_ERROR,
      error: err instanceof Error ? err.message : "Unknown",
    });

    return NextResponse.json({
      status: job.status,
      ...(isStale ? { warning: "Analysis is taking longer than usual" } : {}),
    });
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Format cached analysis results for the API response. */
function formatCachedResults(cached: Map<AiFeatureType, { id: string; result: unknown; model: string; inputTokens: number; outputTokens: number; durationMs: number; stale: boolean; createdAt: Date | null; findingActions: Record<string, unknown> | null }>) {
  return [...cached.entries()].map(([feature, analysis]) => ({
    feature,
    analysisId: analysis.id,
    result: analysis.result,
    model: analysis.model,
    inputTokens: analysis.inputTokens,
    outputTokens: analysis.outputTokens,
    durationMs: analysis.durationMs,
    cached: true as const,
    stale: analysis.stale,
    createdAt: analysis.createdAt?.toISOString() ?? null,
    findingActions: analysis.findingActions ?? null,
  }));
}

/**
 * Recompute the ephemeral anchor map for review/pre_signing features.
 * Requires fetching the Yjs doc + redlines + comments from DB.
 */
async function recomputeAnchorMap(
  contractId: string,
  features: AiFeatureType[],
  party: RedlineParty,
  context: { contract: { contractType?: string | null } },
): Promise<Record<string, unknown> | null> {
  const needsAnchors = features.includes("review") || features.includes("pre_signing");
  if (!needsAnchors) return null;

  // Fetch Yjs doc.
  const docRow = await dbClient.query.contractDocuments.findFirst({
    where: eq(contractDocuments.contractId, contractId),
  });
  if (!docRow) return null;

  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, docRow.ydoc);
  const tiptapJson = yDocToProsemirrorJSON(ydoc, "default") as JSONContent;
  ydoc.destroy();

  // Fetch redlines + comments.
  const allRedlines = await dbClient.query.redlines.findMany({
    where: eq(redlines.contractId, contractId),
    orderBy: [asc(redlines.createdAt)],
  });

  const commentVisibilityFilter = or(
    eq(comments.visibility, "external"),
    and(eq(comments.visibility, "internal"), eq(comments.party, party)),
  );
  const allComments = await dbClient.query.comments.findMany({
    where: and(eq(comments.contractId, contractId), commentVisibilityFilter),
    orderBy: [asc(comments.createdAt)],
  });

  const commentIds = allComments.map((c) => c.id);
  const firstThreadByCommentId = new Map<string, string>();
  if (commentIds.length > 0) {
    const threadVisibilityFilter = or(
      eq(commentThreads.visibility, "external"),
      and(eq(commentThreads.visibility, "internal"), eq(commentThreads.party, party)),
    );
    const threads = await dbClient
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
    callerParty: party,
    contractType: (context.contract.contractType ?? null) as string | null,
  };

  const { anchorMap } = extractForAi(tiptapJson, ctx);
  return anchorMap;
}
