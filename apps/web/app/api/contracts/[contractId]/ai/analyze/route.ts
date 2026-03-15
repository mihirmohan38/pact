/**
 * POST /api/contracts/[contractId]/ai/analyze
 *
 * Trigger AI analysis on a contract. Returns results either as:
 *   - JSON (cache hits — all requested features already cached)
 *   - SSE stream (cache misses — keeps Vercel connection alive during long Claude calls)
 *
 * The SSE stream sends periodic `:ping` comments every 10 seconds to prevent
 * Vercel from killing the serverless function during long-running Claude API
 * calls (adaptive thinking on 40+ page contracts can take 5-10 minutes).
 * The final result is sent as `data: { type: "result", ... }` once the
 * pipeline completes, followed by `data: { type: "done" }`.
 *
 * ⚠️ TECH DEBT: This streaming approach is a workaround for Vercel Hobby's
 * 300s maxDuration limit. For production, replace with async job + polling
 * (Inngest or pg-boss worker) so the function returns immediately and the
 * client polls for results. See memory/project_streaming_workaround.md.
 *
 * Pipeline:
 *   1. Auth via resolveContractAccess — determines caller's party.
 *   2. Fetch Yjs binary → hydrate Y.Doc → extract ProseMirror JSON.
 *   3. Fetch redlines + comments from DB.
 *   4. Compute content hash (docVersion) for cache key.
 *   5. Check cache — return cached results for any features that have hits.
 *   6. For cache misses: extract Markdown → run Claude pipeline → cache results.
 *   7. Return merged cached + fresh results.
 *
 * Request body (optional):
 *   { features?: AiFeatureType[] }
 *   Defaults to DEFAULT_ANALYSIS_FEATURES if omitted.
 *
 * Rate limiting:
 *   Per-org rate limiting is deferred to Phase 7b. The rate limit config
 *   exists in config.ts but is not enforced yet — we'll add pg-boss job
 *   counting or a Redis counter when the worker service is built.
 *
 * Error handling:
 *   - Partial results: if some features fail, we still return the ones that
 *     succeeded. The `errors` array contains details for each failure.
 *   - Document size: rejects documents over AI_SIZE_LIMITS.maxMarkdownChars.
 *   - Missing document: 404 if the contract has never been opened in the editor.
 */
import { NextRequest, NextResponse } from "next/server";
import { db, contractDocuments, redlines, comments, commentThreads } from "@pact/db";
import { eq, asc, and, or, inArray } from "drizzle-orm";
import * as Y from "yjs";
import { yDocToProsemirrorJSON } from "@tiptap/y-tiptap";
import type { JSONContent } from "@tiptap/core";
import { z } from "zod";
import { resolveContractAccess } from "@/lib/contract-access";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { computeDocVersion, computeTextHash } from "@/lib/ai/hash";
import { extractForAi } from "@/lib/ai/extract";
import type { ExtractionContext, RedlineRow, CommentRow } from "@/lib/ai/extract";
import { getCachedAnalyses, cacheAnalysis } from "@/lib/ai/cache";
import { analyzeContract } from "@/lib/ai/pipeline";
import { AI_SIZE_LIMITS, DEFAULT_ANALYSIS_FEATURES } from "@/lib/ai/config";
import { extractDefinedTerms } from "@/lib/ai/party-detection";
import { AI_FEATURE_TYPES } from "@pact/db";
import type { AiFeatureType } from "@pact/db";

type Params = { params: Promise<{ contractId: string }> };

// ─── Request Schema ──────────────────────────────────────────────────────────

const analyzeRequestSchema = z.object({
  features: z
    .array(z.enum(AI_FEATURE_TYPES as unknown as [string, ...string[]]))
    .min(1)
    .optional(),
});

// ─── POST ────────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest, { params }: Params) {
  const { contractId } = await params;
  const result = await resolveContractAccess(contractId);
  if ("error" in result) return result.error;
  const { context } = result;

  // Viewers cannot trigger AI analysis.
  if (context.role === "viewer") {
    return NextResponse.json(
      { error: "Insufficient permissions to run AI analysis" },
      { status: 403 },
    );
  }

  const log = createChildLogger({
    contractId,
    userId: context.session.user.id,
    orgId: context.contract.orgId,
  });

  // Parse request body (features are optional — defaults to standard bundle).
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    // Empty body is fine — we'll use defaults.
    body = {};
  }

  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request", issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const requestedFeatures = (parsed.data.features ?? DEFAULT_ANALYSIS_FEATURES) as AiFeatureType[];
  const callerParty = context.party;

  // A/B test flags for latency benchmarking. TODO: Remove after tuning.
  const sp = request.nextUrl.searchParams;
  const skipStructuredOutput = sp.get("nostructured") === "1";
  const overrideBudgetTokens = sp.get("budget") ? Number(sp.get("budget")) : undefined;
  const overrideEffort = sp.get("effort") ?? undefined;
  const disableThinking = sp.get("nothinking") === "1";
  const skipCache = sp.get("nocache") === "1";

  // ── Timing instrumentation ─────────────────────────────────────────────────
  // Logs where time is spent so we can identify bottlenecks.
  const t0 = Date.now();
  const timing: Record<string, number> = {};
  function mark(label: string) { timing[label] = Date.now() - t0; }

  // ── 1. Fetch Yjs binary → ProseMirror JSON ─────────────────────────────────

  const docRow = await db.query.contractDocuments.findFirst({
    where: eq(contractDocuments.contractId, contractId),
  });
  if (!docRow) {
    return NextResponse.json(
      { error: "No document content. Open the contract in the editor first." },
      { status: 404 },
    );
  }
  mark("1_fetch_doc");

  const ydoc = new Y.Doc();
  Y.applyUpdate(ydoc, docRow.ydoc);
  const tiptapJson = yDocToProsemirrorJSON(ydoc, "default") as JSONContent;
  ydoc.destroy();
  mark("1_hydrate_yjs");

  // ── 2. Fetch redlines + comments ────────────────────────────────────────────

  const allRedlines = await db.query.redlines.findMany({
    where: eq(redlines.contractId, contractId),
    orderBy: [asc(redlines.createdAt)],
  });

  // Comments: fetch with party-scoped visibility (same filter as GET /comments).
  const commentVisibilityFilter = or(
    eq(comments.visibility, "external"),
    and(eq(comments.visibility, "internal"), eq(comments.party, callerParty)),
  );
  const allComments = await db.query.comments.findMany({
    where: and(eq(comments.contractId, contractId), commentVisibilityFilter),
    orderBy: [asc(comments.createdAt)],
  });

  // Fetch the first thread reply for each comment (the initial comment body).
  // Comments store their body in the first commentThread row.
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
      .where(
        and(
          inArray(commentThreads.commentId, commentIds),
          threadVisibilityFilter,
        ),
      )
      .orderBy(asc(commentThreads.createdAt));

    // Take the first visible thread reply per comment as the body.
    for (const thread of threads) {
      if (!firstThreadByCommentId.has(thread.commentId)) {
        firstThreadByCommentId.set(thread.commentId, thread.body);
      }
    }
  }
  mark("2_fetch_redlines_comments");

  // ── 3. Compute content hash (docVersion) ────────────────────────────────────

  const redlineStates = allRedlines.map((r) => ({
    id: r.id,
    status: r.status,
  }));
  const docVersion = computeDocVersion(tiptapJson, redlineStates);
  const textHash = computeTextHash(tiptapJson, redlineStates);
  mark("3_compute_hash");

  // ── 4. Check cache ──────────────────────────────────────────────────────────

  const cached = skipCache
    ? new Map()
    : await getCachedAnalyses(
        contractId,
        docVersion,
        requestedFeatures,
        callerParty,
      );

  const cachedResults = [...cached.entries()].map(([feature, analysis]) => ({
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

  const missingFeatures = requestedFeatures.filter((f) => !cached.has(f));
  mark("4_check_cache");

  // All features cached — return immediately.
  if (missingFeatures.length === 0) {
    log.info({
      event: "ai.analyze.cache_hit",
      features: requestedFeatures,
      docVersion,
    });

    // For review/pre_signing cache hits, we still need the anchor map (ephemeral, recomputed).
    // Run extraction to rebuild it.
    let cacheAnchorMap: Record<string, unknown> | undefined;
    if (requestedFeatures.includes("review") || requestedFeatures.includes("pre_signing")) {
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
      const { anchorMap: recomputedAnchors } = extractForAi(tiptapJson, ctx);
      cacheAnchorMap = recomputedAnchors;
    }

    return NextResponse.json({
      docVersion,
      results: cachedResults,
      errors: [],
      ...(cacheAnchorMap ? { anchorMap: cacheAnchorMap } : {}),
    });
  }

  // ── 5. Extract Markdown for Claude ──────────────────────────────────────────

  // Map DB rows to the shape the extractor expects.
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

  const extractionContext: ExtractionContext = {
    redlines: redlineRows,
    comments: commentRows,
    callerParty,
    contractType: (context.contract.contractType as string | null) ?? null,
  };

  const { markdown, metadata, anchorMap } = extractForAi(tiptapJson, extractionContext);
  mark("5_extract_markdown");

  // Include anchorMap in response when review or pre_signing feature is requested
  const includeAnchors =
    requestedFeatures.includes("review") || requestedFeatures.includes("pre_signing");

  // ── 5b. Size check ──────────────────────────────────────────────────────────

  // Warn at 150k chars (analysis may degrade), reject at 200k
  const sizeWarning = markdown.length > 150_000 && markdown.length <= AI_SIZE_LIMITS.maxMarkdownChars
    ? "Large document — analysis may take longer and cost more. Results may be less precise."
    : undefined;

  if (markdown.length > AI_SIZE_LIMITS.maxMarkdownChars) {
    return NextResponse.json(
      {
        error: `Document is too large for AI analysis (${markdown.length.toLocaleString()} characters, max ${AI_SIZE_LIMITS.maxMarkdownChars.toLocaleString()}).`,
        docVersion,
        results: cachedResults,
        errors: missingFeatures.map((f) => ({
          feature: f,
          error: "Document exceeds size limit",
        })),
      },
      { status: 413 },
    );
  }

  // ── 6. Run Claude pipeline via SSE stream ───────────────────────────────────
  //
  // Returns an SSE stream instead of a JSON response. Periodic pings keep
  // the Vercel serverless function alive during long Claude API calls
  // (adaptive thinking on large contracts can take 5-10+ minutes).
  //
  // Event types sent to the client:
  //   :ping                          — keep-alive comment (every 10s)
  //   data: { type: "status", ... }  — progress update
  //   data: { type: "result", ... }  — final analysis result (same shape as old JSON response)
  //   data: { type: "done" }         — stream complete
  //   data: { type: "error", ... }   — pipeline error

  log.info({
    event: "ai.analyze.start",
    features: missingFeatures,
    cachedFeatures: requestedFeatures.filter((f) => cached.has(f)),
    docVersion,
    markdownChars: markdown.length,
    skipStructuredOutput,
  });

  // v2: Inject party names from contract row if available (set during import
  // or via party confirmation dialog). Falls back to extraction-derived names.
  const contractPartyNames =
    context.contract.userPartyName && context.contract.counterpartyName
      ? {
          internal: context.contract.userPartyName,
          counterparty: context.contract.counterpartyName,
        }
      : extractionContext.partyNames ?? undefined;

  // Extract defined terms from quick scan results (e.g. "Client" / "Provider").
  // These help the LLM map contract-defined labels to actual parties.
  const rawTerms = extractDefinedTerms(context.contract.quickScan);
  const definedTerms = rawTerms
    ? { internal: rawTerms.user, counterparty: rawTerms.counterparty }
    : undefined;

  const encoder = new TextEncoder();
  const sseStream = new ReadableStream({
    async start(controller) {
      // Helper to send an SSE data event.
      const send = (event: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
      };

      // Keep-alive pings every 10 seconds to prevent Vercel from killing
      // the function during long Claude API calls.
      const pingInterval = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`:ping\n\n`));
        } catch {
          // Controller already closed — ignore.
        }
      }, 10_000);

      try {
        send({ type: "status", message: "Analyzing contract..." });

        const startTime = Date.now();
        mark("6_pipeline_start");

        const pipeline = await analyzeContract({
          contractId,
          docVersion,
          markdown,
          metadata,
          features: missingFeatures,
          triggeredBy: context.session.user.id,
          callerParty,
          ...(contractPartyNames ? { partyNames: contractPartyNames } : {}),
          ...(definedTerms ? { definedTerms } : {}),
          ...(skipStructuredOutput ? { skipStructuredOutput: true } : {}),
          ...(overrideBudgetTokens !== undefined ? { overrideBudgetTokens } : {}),
          ...(overrideEffort ? { overrideEffort } : {}),
          ...(disableThinking ? { disableThinking: true } : {}),
        });

        const totalDuration = Date.now() - startTime;
        mark("6_pipeline_done");

        // ── 7. Cache fresh results ──────────────────────────────────────────
        const cachePromises = pipeline.results.map((r) =>
          cacheAnalysis(contractId, docVersion, callerParty, {
            feature: r.feature,
            result: r.result,
            model: r.model,
            inputTokens: r.inputTokens,
            outputTokens: r.outputTokens,
            durationMs: r.durationMs,
            triggeredBy: context.session.user.id,
            textHash,
          }).catch((err) => {
            log.error({
              event: "ai.analyze.cache_write_failed",
              feature: r.feature,
              error: err instanceof Error ? err.message : "Unknown error",
            });
          }),
        );

        await Promise.allSettled(cachePromises);
        mark("7_cache_writes");

        // ── 8. Build and send final result ──────────────────────────────────
        const freshResults = pipeline.results.map((r) => ({
          feature: r.feature,
          result: r.result,
          model: r.model,
          inputTokens: r.inputTokens,
          outputTokens: r.outputTokens,
          durationMs: r.durationMs,
          cached: false as const,
          stale: false,
          createdAt: new Date().toISOString(),
          findingActions: null,
        }));

        mark("8_response_ready");

        log.info({
          event: "ai.analyze.complete",
          docVersion,
          freshFeatures: pipeline.results.map((r) => r.feature),
          errorFeatures: pipeline.errors.map((e) => e.feature),
          totalDurationMs: totalDuration,
          totalInputTokens: pipeline.results.reduce((sum, r) => sum + r.inputTokens, 0),
          totalOutputTokens: pipeline.results.reduce((sum, r) => sum + r.outputTokens, 0),
          timing,
        });

        send({
          type: "result",
          data: {
            docVersion,
            results: [...cachedResults, ...freshResults],
            errors: pipeline.errors,
            ...(includeAnchors ? { anchorMap } : {}),
            ...(sizeWarning ? { warning: sizeWarning } : {}),
            _timing: timing,
            _test: { skipStructuredOutput, overrideBudgetTokens, overrideEffort, disableThinking },
          },
        });
        send({ type: "done" });
      } catch (err) {
        const errorMsg =
          err instanceof Error ? err.message : "Unknown pipeline error";

        log.error({
          event: "ai.analyze.error",
          error: errorMsg,
        });

        send({ type: "error", error: errorMsg });
      } finally {
        clearInterval(pingInterval);
        controller.close();
      }
    },
  });

  return new Response(sseStream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
