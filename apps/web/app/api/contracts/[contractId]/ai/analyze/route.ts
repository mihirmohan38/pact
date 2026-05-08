/**
 * POST /api/contracts/[contractId]/ai/analyze
 *
 * Trigger AI analysis on a contract. Returns results as JSON:
 *   - 200: All features cached or inline features completed
 *   - 202: Heavy features (review) dispatched to Anthropic Batch API
 *
 * Feature routing:
 *   - "review" → Anthropic Message Batches API (async, 50% cheaper, no timeout)
 *   - All others → inline on Vercel (fast features like triage, <60s)
 *
 * When review is dispatched as a batch, the response includes a `jobId`.
 * The client polls GET /api/ai/jobs/[jobId] every 10 seconds for results.
 * Results persist even if the user closes the tab.
 *
 * Pipeline:
 *   1. Auth via resolveContractAccess — determines caller's party.
 *   2. Fetch Yjs binary → hydrate Y.Doc → extract ProseMirror JSON.
 *   3. Fetch redlines + comments from DB.
 *   4. Compute content hash (docVersion) for cache key.
 *   5. Check cache — return cached results for any features that have hits.
 *   6. For cache misses:
 *      a. Inline features → run Claude pipeline → cache results → return.
 *      b. Batch features → submit to Anthropic Batch API → return jobId.
 *
 * Request body (optional):
 *   {
 *     features?: AiFeatureType[],
 *     analysisType?: "full" | "delta",   // default: "full"
 *     baselineDate?: string,             // ISO 8601 datetime (delta only)
 *     partyFilter?: "counterparty" | "internal" (delta only)
 *   }
 *   Defaults to DEFAULT_ANALYSIS_FEATURES / full review if omitted.
 *   Delta reviews require at least one of baselineDate or partyFilter.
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
import Anthropic from "@anthropic-ai/sdk";
import { db, contractDocuments, redlines, comments, commentThreads, aiJobs } from "@pact/db";
import { eq, asc, and, or, inArray, desc } from "drizzle-orm";
import * as Y from "yjs";
import { yDocToProsemirrorJSON } from "@tiptap/y-tiptap";
import type { JSONContent } from "@tiptap/core";
import { z } from "zod";
import { resolveContractAccess } from "@/lib/contract-access";
import { createChildLogger, LOG_EVENTS } from "@pact/logger";
import { computeDocVersion, computeTextHash } from "@/lib/ai/hash";
import { extractForAi, annotateDeltaContext } from "@/lib/ai/extract";
import type { ExtractionContext, RedlineRow, CommentRow } from "@/lib/ai/extract";
import { getCachedAnalyses, cacheAnalysis } from "@/lib/ai/cache";
import { computeChangeSummary } from "@/lib/ai/delta-summary";
import type { ChangeSummary } from "@/lib/ai/schemas";
import { analyzeContract } from "@/lib/ai/pipeline";
import {
  AI_SIZE_LIMITS,
  DEFAULT_ANALYSIS_FEATURES,
  AI_MODELS,
  AI_MAX_TOKENS,
  AI_THINKING_CONFIG,
  AI_EFFORT_CONFIG,
} from "@/lib/ai/config";
import { extractDefinedTerms } from "@/lib/ai/party-detection";
import { AI_FEATURE_TYPES } from "@pact/db";
import type { AiFeatureType } from "@pact/db";
import { aiJsonSchemas } from "@/lib/ai/schemas";
import { buildReviewPrompt } from "@/lib/ai/prompts/review";

type Params = { params: Promise<{ contractId: string }> };

// ─── Request Schema ──────────────────────────────────────────────────────────

const analyzeRequestSchema = z
  .object({
    features: z
      .array(z.enum(AI_FEATURE_TYPES as unknown as [string, ...string[]]))
      .min(1)
      .optional(),
    analysisType: z.enum(["full", "delta"]).default("full"),
    baselineDate: z.string().datetime().optional(),
    partyFilter: z.enum(["counterparty", "internal"]).optional(),
  })
  .refine(
    (data) => {
      if (data.analysisType === "delta") {
        return data.baselineDate !== undefined || data.partyFilter !== undefined;
      }
      return true;
    },
    { message: "Delta review requires at least one of baselineDate or partyFilter" },
  );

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
  const isDelta = parsed.data.analysisType === "delta";

  // ── Delta-specific validation ──────────────────────────────────────────────
  if (isDelta) {
    // Validate baselineDate is not in the future.
    if (parsed.data.baselineDate) {
      const baselineDate = new Date(parsed.data.baselineDate);
      if (baselineDate > new Date()) {
        return NextResponse.json(
          { error: "baselineDate cannot be in the future" },
          { status: 400 },
        );
      }
    }

    // Validate partyMap exists when partyFilter is requested.
    if (parsed.data.partyFilter && !context.contract.partyMap) {
      return NextResponse.json(
        { error: "Classify authors first — party map is required for party-filtered delta reviews" },
        { status: 400 },
      );
    }
  }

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

  // ── 3b. Compute change summary for delta reviews ─────────────────────────

  let changeSummary: ChangeSummary | undefined;
  if (isDelta) {
    changeSummary = await computeChangeSummary(contractId, {
      ...(parsed.data.baselineDate ? { baselineDate: new Date(parsed.data.baselineDate) } : {}),
      ...(parsed.data.partyFilter ? { partyFilter: parsed.data.partyFilter } : {}),
      ...(context.contract.partyMap ? { partyMap: context.contract.partyMap as Record<string, string> } : {}),
    });
    mark("3b_compute_change_summary");
  }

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

  const { markdown: rawMarkdown, metadata, anchorMap } = extractForAi(tiptapJson, extractionContext);
  mark("5_extract_markdown");

  // ── 5a. Annotate delta context ─────────────────────────────────────────────
  // For delta reviews, wrap matching [INSERTED]/[DELETED]/[COMMENT] blocks with
  // [DELTA] tags so Claude knows which changes to focus on.
  let markdown = rawMarkdown;
  if (isDelta) {
    markdown = annotateDeltaContext(
      rawMarkdown,
      allRedlines.map((r) => ({
        id: r.id,
        authorDisplayName: r.authorDisplayName,
        createdAt: r.createdAt,
        markId: r.markId,
      })),
      allComments.map((c) => ({
        id: c.id,
        authorDisplayName: c.authorDisplayName,
        createdAt: c.createdAt,
      })),
      {
        ...(parsed.data.partyFilter ? { partyFilter: parsed.data.partyFilter } : {}),
        ...(parsed.data.baselineDate ? { baselineDate: new Date(parsed.data.baselineDate) } : {}),
        ...(context.contract.partyMap
          ? { partyMap: context.contract.partyMap as Record<string, "internal" | "counterparty"> }
          : {}),
      },
    );
    mark("5a_annotate_delta");
  }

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

  // ── 6. Route features: batch (heavy) vs inline (fast) ────────────────────

  // Features that require background processing (exceed Vercel's 300s limit).
  // Currently only "review" — all others complete in <60s.
  const BATCH_FEATURES: AiFeatureType[] = ["review"];

  const batchFeatures = missingFeatures.filter((f) => BATCH_FEATURES.includes(f));
  const inlineFeatures = missingFeatures.filter((f) => !BATCH_FEATURES.includes(f));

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

  log.info({
    event: "ai.analyze.start",
    features: missingFeatures,
    cachedFeatures: requestedFeatures.filter((f) => cached.has(f)),
    batchFeatures,
    inlineFeatures,
    docVersion,
    markdownChars: markdown.length,
    skipStructuredOutput,
    ...(isDelta ? {
      analysisType: "delta",
      partyFilter: parsed.data.partyFilter,
      baselineDate: parsed.data.baselineDate,
      changeSummary,
    } : {}),
  });

  // ── 6a. Run inline features on Vercel (fast features like triage) ─────────

  let inlineResults: {
    feature: AiFeatureType;
    result: unknown;
    model: string;
    inputTokens: number;
    outputTokens: number;
    durationMs: number;
    cached: false;
    stale: false;
    createdAt: string;
    findingActions: null;
  }[] = [];
  let inlineErrors: { feature: AiFeatureType; error: string; code?: number }[] = [];

  if (inlineFeatures.length > 0) {
    const startTime = Date.now();
    mark("6a_inline_start");

    const pipeline = await analyzeContract({
      contractId,
      docVersion,
      markdown,
      metadata,
      features: inlineFeatures,
      triggeredBy: context.session.user.id,
      callerParty,
      ...(contractPartyNames ? { partyNames: contractPartyNames } : {}),
      ...(definedTerms ? { definedTerms } : {}),
      ...(skipStructuredOutput ? { skipStructuredOutput: true } : {}),
      ...(overrideBudgetTokens !== undefined ? { overrideBudgetTokens } : {}),
      ...(overrideEffort ? { overrideEffort } : {}),
      ...(disableThinking ? { disableThinking: true } : {}),
      // Delta fields — passed through to the prompt builder for delta reviews.
      ...(isDelta
        ? {
            analysisType: "delta" as const,
            ...(parsed.data.partyFilter ? { partyFilter: parsed.data.partyFilter } : {}),
            ...(parsed.data.baselineDate ? { baselineDate: new Date(parsed.data.baselineDate) } : {}),
            ...(changeSummary ? { changeSummary } : {}),
            ...(context.contract.partyMap
              ? { partyMap: context.contract.partyMap as Record<string, "internal" | "counterparty"> }
              : {}),
          }
        : {}),
    });

    mark("6a_inline_done");

    // Cache inline results.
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
        analysisType: parsed.data.analysisType,
      }).catch((err) => {
        log.error({
          event: "ai.analyze.cache_write_failed",
          feature: r.feature,
          error: err instanceof Error ? err.message : "Unknown error",
        });
      }),
    );
    await Promise.allSettled(cachePromises);

    inlineResults = pipeline.results.map((r) => ({
      feature: r.feature,
      result: r.result,
      model: r.model,
      inputTokens: r.inputTokens,
      outputTokens: r.outputTokens,
      durationMs: r.durationMs,
      cached: false as const,
      stale: false as const,
      createdAt: new Date().toISOString(),
      findingActions: null,
    }));
    inlineErrors = pipeline.errors;

    log.info({
      event: "ai.analyze.complete",
      docVersion,
      freshFeatures: pipeline.results.map((r) => r.feature),
      errorFeatures: pipeline.errors.map((e) => e.feature),
      totalDurationMs: Date.now() - startTime,
      totalInputTokens: pipeline.results.reduce((sum, r) => sum + r.inputTokens, 0),
      totalOutputTokens: pipeline.results.reduce((sum, r) => sum + r.outputTokens, 0),
      timing,
    });
  }

  // ── No batch features needed — return inline + cached results ─────────────

  if (batchFeatures.length === 0) {
    return NextResponse.json({
      docVersion,
      results: [...cachedResults, ...inlineResults],
      errors: inlineErrors,
      ...(includeAnchors ? { anchorMap } : {}),
      ...(sizeWarning ? { warning: sizeWarning } : {}),
      ...(changeSummary ? { changeSummary } : {}),
    });
  }

  // ── 6b. Submit batch for heavy features (review) ──────────────────────────

  // Deduplication: check for existing pending/processing job for the same
  // (contractId, docVersion, party). Return existing jobId if found.
  // Skip dedup for delta reviews — each has unique baseline/filters.
  const existingJob = isDelta
    ? null
    : await db.query.aiJobs.findFirst({
        where: and(
          eq(aiJobs.contractId, contractId),
          eq(aiJobs.docVersion, docVersion),
          eq(aiJobs.party, callerParty),
          inArray(aiJobs.status, ["pending", "processing"]),
        ),
        orderBy: desc(aiJobs.createdAt),
      });

  if (existingJob) {
    log.info({
      event: LOG_EVENTS.AI_BATCH_DEDUPLICATED,
      jobId: existingJob.id,
      contractId,
    });

    return NextResponse.json(
      {
        jobId: existingJob.id,
        status: existingJob.status,
        ...(cachedResults.length > 0 || inlineResults.length > 0
          ? { results: [...cachedResults, ...inlineResults] }
          : {}),
        errors: inlineErrors,
        ...(includeAnchors ? { anchorMap } : {}),
        ...(sizeWarning ? { warning: sizeWarning } : {}),
        ...(changeSummary ? { changeSummary } : {}),
      },
      { status: 202 },
    );
  }

  // Build Claude message params for the batch request.
  // Currently only "review" goes through batch, so we build params for it directly.
  const prompt = buildReviewPrompt({
    markdown,
    metadata,
    callerParty,
    ...(contractPartyNames ? { partyNames: contractPartyNames } : {}),
    ...(definedTerms ? { definedTerms } : {}),
    // Delta fields — adds [DELTA REVIEW INSTRUCTIONS] to user message
    // while keeping system prompt stable for Anthropic prompt caching.
    ...(isDelta
      ? {
          delta: {
            ...(parsed.data.partyFilter ? { partyFilter: parsed.data.partyFilter } : {}),
            ...(parsed.data.baselineDate ? { baselineDate: new Date(parsed.data.baselineDate) } : {}),
            ...(context.contract.partyMap
              ? { partyMap: context.contract.partyMap as Record<string, "internal" | "counterparty"> }
              : {}),
          },
        }
      : {}),
  });

  const model = AI_MODELS["review"];
  const maxTokens = AI_MAX_TOKENS["review"];
  const thinkingConfig = disableThinking ? undefined : AI_THINKING_CONFIG["review"];
  const effortConfig = overrideEffort ?? AI_EFFORT_CONFIG["review"];
  const jsonSchema = skipStructuredOutput ? undefined : aiJsonSchemas["review"];

  const batchParams: Record<string, unknown> = {
    model,
    max_tokens: maxTokens,
    system: prompt.system,
    messages: [{ role: "user", content: prompt.user }],
    ...(thinkingConfig ? { thinking: thinkingConfig } : {}),
  };

  // Build output_config (effort + structured output).
  const outputConfig: Record<string, unknown> = {};
  if (effortConfig) outputConfig.effort = effortConfig;
  if (jsonSchema) {
    outputConfig.format = { type: "json_schema", schema: jsonSchema };
  }
  if (Object.keys(outputConfig).length > 0) {
    batchParams.output_config = outputConfig;
  }

  mark("6b_batch_params_built");

  try {
    const anthropic = new Anthropic();
    const batch = await anthropic.messages.batches.create({
      requests: [{
        custom_id: `review-${contractId}`,
        params: batchParams as unknown as Anthropic.Messages.BatchCreateParams.Request["params"],
      }],
    });

    mark("6b_batch_submitted");

    // Create job row.
    const [job] = await db.insert(aiJobs).values({
      contractId,
      docVersion,
      textHash,
      party: callerParty,
      features: batchFeatures,
      triggeredBy: context.session.user.id,
      anthropicBatchId: batch.id,
      anthropicCreatedAt: new Date(batch.created_at),
    }).returning({ id: aiJobs.id });

    log.info({
      event: LOG_EVENTS.AI_BATCH_SUBMITTED,
      jobId: job!.id,
      batchId: batch.id,
      features: batchFeatures,
      docVersion,
      markdownChars: markdown.length,
    });

    // Return 202 with jobId. Include any cached/inline results.
    return NextResponse.json(
      {
        jobId: job!.id,
        status: "pending" as const,
        ...(cachedResults.length > 0 || inlineResults.length > 0
          ? { results: [...cachedResults, ...inlineResults] }
          : {}),
        errors: inlineErrors,
        ...(includeAnchors ? { anchorMap } : {}),
        ...(sizeWarning ? { warning: sizeWarning } : {}),
        ...(changeSummary ? { changeSummary } : {}),
      },
      { status: 202 },
    );
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : "Unknown error";

    log.error({
      event: "ai.analyze.error",
      error: `Batch dispatch failed: ${errorMsg}`,
    });

    return NextResponse.json(
      { error: "Unable to start analysis. Please try again." },
      { status: 500 },
    );
  }
}
