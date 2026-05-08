# TDD — AI Background Processing via Claude Batch API

**Feature:** Offload heavy Claude API calls to Anthropic's Message Batches API
**Status:** Designed, not started
**PRD:** `docs/features/ai/worker-prd.md`
**Fallback:** `docs/features/ai/worker-tdd.md` (Fly.io worker — build only if batch latency is unacceptable)
**Depends on:** Phase 7a AI pipeline (built)

---

## Technical Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Processing model | Claude Message Batches API | Zero infra. 50% cheaper tokens. No timeout. Polling-based (same UX as worker would be). |
| Scope | `review` feature only | Only feature that exceeds Vercel's 300s. All others stay inline on Vercel. |
| Batch size | 1 request per batch | Simplest. Each user's analysis = 1 batch. Future: cross-user batching. |
| Client delivery | Polling (10s interval) | Batch processing is minutes-scale. 10s polls = ~6 requests/min, negligible load. |
| Job tracking | `ai_jobs` table | Same table used by both batch API and future Fly.io fallback. Clean swap. |
| Latency tracking | Timestamps on `ai_jobs` + Anthropic's batch timestamps | Wall clock, Anthropic processing time, and queue delay — all tracked per job. |
| Structured output | Yes — `output_config` in batch params | Batch API supports structured output. Same grammar-constrained JSON as real-time. |
| Thinking | Yes — adaptive thinking in batch params | Batch API supports thinking. Same config as real-time. Recommended for budgets >32k. |
| Prompt caching | Yes — compatible with batch API | 50% batch discount stacks with prompt caching discount. |
| Fallback trigger | Latency metrics | If median wall clock >15 min (7-day rolling), switch to Fly.io worker. |

---

## Architecture

```
User clicks "Deep Analysis"
    │
    ▼
Frontend: useAiAnalysis.analyzeReview()
    │ POST /api/contracts/[id]/ai/analyze  { features: ["review"] }
    ▼
Vercel route handler (< 2s):
  1. resolveContractAccess() — auth + party
  2. Fetch Yjs binary → hydrate → ProseMirror JSON
  3. Fetch redlines + comments (party-scoped visibility)
  4. Compute docVersion + textHash
  5. Check cache → if HIT, return 200 JSON immediately
  6. Extract Markdown + anchorMap
  7. Size check (reject >200k chars)
  8. Build Claude message params (system prompt, user message, config)
  9. Submit batch: anthropic.messages.batches.create({ requests: [{ ... }] })
 10. INSERT INTO ai_jobs (batchId, status: "pending")
 11. Return 202 { jobId, status: "pending" }
    │
    ▼                                           ┌────────────────────────┐
Client receives { jobId }                       │   ANTHROPIC BATCH API  │
  │                                             │                        │
  │ polls GET /api/ai/jobs/[id]                 │  Processes request     │
  │ every 10s                                   │  asynchronously        │
  │                                             │  (minutes to ~1 hour)  │
  ▼                                             │                        │
Polling endpoint:                               │  No timeout limit      │
  1. Read ai_jobs row                           │  50% cheaper tokens    │
  2. If status === "pending":                   └────────────────────────┘
     → Poll Anthropic: batches.retrieve(batchId)
     → If ended: fetch results, validate, cache, update job
     → If still processing: return { status: "processing" }
  3. If status === "complete": return results
  4. If status === "failed": return error
```

### Why the Polling Endpoint Checks Anthropic (Not a Separate Poller)

The client polls `GET /api/ai/jobs/[jobId]` every 10 seconds. On each poll,
if the job is still pending, the endpoint checks Anthropic's batch status.
This means:

- **No background poller process needed** — no cron, no worker, no always-on compute
- **Zero cost when no one is waiting** — if the user closes the tab, no one polls
- **Instant detection** — within 10s of Anthropic completing, the user sees results
- **Self-healing** — if a poll fails, the next one retries automatically

When the user re-opens the contract later, the mount-time cache check
(`GET /api/ai/cached`) loads results from `contract_ai_analyses` — no polling
needed.

### Cache Hit Path (unchanged)

When `review` is already cached for the current `docVersion`, the analyze route
returns results as JSON immediately. No batch, no job, no polling. This path is
identical to today.

### Feature Routing

Only `review` is dispatched to the batch API. All other features run inline.

```typescript
// Features that require background processing (exceed Vercel's 300s limit).
const BATCH_FEATURES: AiFeatureType[] = ["review"];

const batchFeatures = missingFeatures.filter(f => BATCH_FEATURES.includes(f));
const inlineFeatures = missingFeatures.filter(f => !BATCH_FEATURES.includes(f));
```

---

## Data Model

### New Table: `ai_jobs`

Tracks the lifecycle of a background analysis job. Results go to the existing
`contract_ai_analyses` cache table. This table coordinates dispatch, polling,
and latency tracking.

```typescript
// packages/db/src/schema/ai-jobs.ts

import {
  index, integer, jsonb, pgTable, text, timestamp, uuid,
} from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { contracts } from "./contracts";
import type { RedlineParty } from "@pact/types";
import type { AiFeatureType } from "./contract-ai-analyses";

export const aiJobs = pgTable("ai_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),

  // The contract being analyzed.
  contractId: uuid("contract_id")
    .notNull()
    .references(() => contracts.id, { onDelete: "cascade" }),

  // Content hash at time of dispatch. Cache key for results.
  docVersion: text("doc_version").notNull(),

  // Which party's perspective.
  party: text("party").notNull().$type<RedlineParty>(),

  // Which features this job is processing (e.g., ["review"]).
  features: jsonb("features").notNull().$type<AiFeatureType[]>(),

  // ── Job lifecycle ───────────────────────────────────────────────
  //   pending:    batch submitted to Anthropic, not yet started
  //   processing: Anthropic is actively processing the batch
  //   complete:   results cached, job finished successfully
  //   failed:     error (Anthropic, validation, or stale timeout)
  //   expired:    Anthropic's 24-hour batch window elapsed
  status: text("status").notNull().default("pending")
    .$type<"pending" | "processing" | "complete" | "failed" | "expired">(),

  // Human-readable error message. Null on success.
  error: text("error"),

  // Per-feature error details for partial failures.
  featureErrors: jsonb("feature_errors").$type<{
    feature: string;
    error: string;
    code?: number;
  }[]>(),

  // Audit trail.
  triggeredBy: text("triggered_by").notNull(),

  // ── Anthropic Batch API fields ──────────────────────────────────
  // The batch ID returned by Anthropic (e.g., "msgbatch_01Hk...").
  anthropicBatchId: text("anthropic_batch_id"),

  // Anthropic's own timestamps (from their response, their clock).
  // Used to compute Anthropic processing time vs queue delay.
  anthropicCreatedAt: timestamp("anthropic_created_at", { withTimezone: true }),
  anthropicEndedAt: timestamp("anthropic_ended_at", { withTimezone: true }),

  // ── Latency tracking ───────────────────────────────────────────
  // Wall clock: total time from user click to results delivered.
  // Computed as: completedAt - createdAt (our clock).
  wallClockMs: integer("wall_clock_ms"),

  // Anthropic processing time: how long Anthropic actually spent.
  // Computed as: anthropicEndedAt - anthropicCreatedAt (their clock).
  anthropicProcessingMs: integer("anthropic_processing_ms"),

  // ── Token usage (from batch result) ────────────────────────────
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),

  // ── Timestamps (our clock) ─────────────────────────────────────
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  index("idx_ai_jobs_contract").on(table.contractId),
  index("idx_ai_jobs_poll").on(table.id, table.status),
  // For latency dashboards: find all completed jobs in a date range.
  index("idx_ai_jobs_latency").on(table.status, table.createdAt),
]);

export const aiJobsRelations = relations(aiJobs, ({ one }) => ({
  contract: one(contracts, {
    fields: [aiJobs.contractId],
    references: [contracts.id],
  }),
}));
```

### Latency Metrics (Computed on Job Completion)

When the polling endpoint detects a batch has ended, it computes and stores:

```typescript
// Computed when batch ends and results are fetched.

const now = new Date();
const wallClockMs = now.getTime() - job.createdAt.getTime();

// Anthropic's own processing time (their timestamps).
const anthropicProcessingMs =
  batch.ended_at && batch.created_at
    ? new Date(batch.ended_at).getTime() - new Date(batch.created_at).getTime()
    : null;

await db.update(aiJobs).set({
  status: "complete",
  wallClockMs,
  anthropicProcessingMs,
  inputTokens: result.message.usage.input_tokens,
  outputTokens: result.message.usage.output_tokens,
  completedAt: now,
  anthropicEndedAt: batch.ended_at ? new Date(batch.ended_at) : null,
  updatedAt: now,
}).where(eq(aiJobs.id, job.id));
```

### Latency Dashboard Query

```sql
-- Median and p95 wall clock time over the last 7 days.
-- Use this to decide whether to switch to Fly.io worker.

SELECT
  percentile_cont(0.5) WITHIN GROUP (ORDER BY wall_clock_ms) AS median_ms,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY wall_clock_ms) AS p95_ms,
  avg(wall_clock_ms) AS avg_ms,
  avg(anthropic_processing_ms) AS avg_anthropic_ms,
  avg(wall_clock_ms - COALESCE(anthropic_processing_ms, 0)) AS avg_queue_delay_ms,
  count(*) AS total_jobs,
  count(*) FILTER (WHERE status = 'expired') AS expired_count
FROM ai_jobs
WHERE status IN ('complete', 'expired')
  AND created_at > now() - interval '7 days';
```

---

## API Changes

### Modified: `POST /api/contracts/[id]/ai/analyze`

**Before:** Runs Claude inline via SSE stream for cache misses.

**After:** For `review` cache misses, submits a batch to Anthropic and returns
a `jobId`. All other features still run inline.

#### Dispatch Logic

```typescript
// Pseudocode — replaces the SSE ReadableStream block in analyze/route.ts

import { after } from "next/server";
import Anthropic from "@anthropic-ai/sdk";

// ... existing auth, Yjs hydration, cache check, extraction ...

const BATCH_FEATURES: AiFeatureType[] = ["review"];
const batchFeatures = missingFeatures.filter(f => BATCH_FEATURES.includes(f));
const inlineFeatures = missingFeatures.filter(f => !BATCH_FEATURES.includes(f));

// ── Run inline features on Vercel (fast features like triage) ────────

let inlineResults: FeatureResult[] = [];
let inlineErrors: FeatureError[] = [];
if (inlineFeatures.length > 0) {
  const pipeline = await analyzeContract({
    ...pipelineArgs,
    features: inlineFeatures,
  });
  inlineResults = pipeline.results;
  inlineErrors = pipeline.errors;
  for (const r of pipeline.results) {
    await cacheAnalysis(contractId, docVersion, callerParty, { ...r, textHash });
  }
}

// No batch features needed — return inline results.
if (batchFeatures.length === 0) {
  return NextResponse.json({
    docVersion,
    results: [...cachedResults, ...inlineResults.map(toApiResult)],
    errors: inlineErrors,
    ...(includeAnchors ? { anchorMap } : {}),
  });
}

// ── Submit batch for heavy features ──────────────────────────────────

// Build the Claude message params (same as pipeline.ts would).
const prompt = getPrompt("review", pipelineArgs);
const model = AI_MODELS["review"];
const maxTokens = AI_MAX_TOKENS["review"];
const thinkingConfig = AI_THINKING_CONFIG["review"];
const effortConfig = AI_EFFORT_CONFIG["review"];
const jsonSchema = aiJsonSchemas["review"];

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

const anthropic = new Anthropic();
const batch = await anthropic.messages.batches.create({
  requests: [{
    custom_id: `review-${contractId}`,
    params: batchParams as any,
  }],
});

// Create job row.
const [job] = await db.insert(aiJobs).values({
  contractId,
  docVersion,
  party: callerParty,
  features: batchFeatures,
  triggeredBy: context.session.user.id,
  anthropicBatchId: batch.id,
  anthropicCreatedAt: new Date(batch.created_at),
}).returning({ id: aiJobs.id });

log.info({
  event: LOG_EVENTS.AI_BATCH_SUBMITTED,
  jobId: job.id,
  batchId: batch.id,
  features: batchFeatures,
  docVersion,
  markdownChars: markdown.length,
});

// Return 202 with jobId.
return NextResponse.json(
  {
    jobId: job.id,
    status: "pending" as const,
    ...(cachedResults.length > 0 || inlineResults.length > 0
      ? {
          cachedResults: [
            ...cachedResults,
            ...inlineResults.map(toApiResult),
          ],
        }
      : {}),
    ...(includeAnchors ? { anchorMap } : {}),
    ...(sizeWarning ? { warning: sizeWarning } : {}),
  },
  { status: 202 },
);
```

### New: `GET /api/ai/jobs/[jobId]`

Polling endpoint. Client calls every 10 seconds. On each poll, if the job is
still pending/processing, the endpoint checks Anthropic's batch status.

**File:** `apps/web/app/api/ai/jobs/[jobId]/route.ts`

**Auth:** The job's `contractId` determines access via `resolveContractAccess()`.

#### Implementation

```typescript
// Pseudocode for GET /api/ai/jobs/[jobId]

import Anthropic from "@anthropic-ai/sdk";

export async function GET(request: NextRequest, { params }: Params) {
  const { jobId } = await params;

  const job = await db.query.aiJobs.findFirst({
    where: eq(aiJobs.id, jobId),
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  // Auth: verify caller has access to this contract.
  const access = await resolveContractAccess(job.contractId);
  if ("error" in access) return access.error;

  // ── Terminal states — return immediately ──────────────────────────

  if (job.status === "complete") {
    // Fetch cached results (same as cache hit path in analyze route).
    const cached = await getCachedAnalyses(
      job.contractId, job.docVersion, job.features as AiFeatureType[], job.party,
    );
    const results = formatCachedResults(cached);

    // Recompute anchorMap (ephemeral).
    const anchorMap = await recomputeAnchorMap(job.contractId, job.features);

    return NextResponse.json({
      status: "complete",
      docVersion: job.docVersion,
      results,
      errors: job.featureErrors ?? [],
      ...(anchorMap ? { anchorMap } : {}),
      // Latency info for debugging / transparency.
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

  // ── Stale timeout — pending jobs older than 25 min ────────────────
  // Anthropic says "most within 1 hour", but if we've been waiting 25 min
  // with no progress, something may be wrong. Don't auto-fail — just
  // flag it. The 24-hour Anthropic expiry is the hard backstop.

  const STALE_WARNING_MS = 25 * 60 * 1000;
  const isStale = Date.now() - job.createdAt.getTime() > STALE_WARNING_MS;

  // ── Check Anthropic batch status ──────────────────────────────────

  if (!job.anthropicBatchId) {
    return NextResponse.json({
      status: "failed",
      error: "Job has no batch ID — dispatch may have failed",
    });
  }

  const anthropic = new Anthropic();

  try {
    const batch = await anthropic.messages.batches.retrieve(job.anthropicBatchId);

    // Still processing.
    if (batch.processing_status !== "ended") {
      // Update status to "processing" if Anthropic has started.
      if (job.status === "pending" && batch.request_counts.processing > 0) {
        await db.update(aiJobs).set({
          status: "processing",
          updatedAt: new Date(),
        }).where(eq(aiJobs.id, jobId));
      }

      return NextResponse.json({
        status: job.status === "pending" ? "pending" : "processing",
        ...(isStale ? { warning: "Analysis is taking longer than usual" } : {}),
      });
    }

    // ── Batch ended — fetch and process results ─────────────────────

    // Check for expiry / cancellation.
    if (batch.request_counts.expired > 0) {
      await db.update(aiJobs).set({
        status: "expired",
        error: "Analysis expired — Anthropic did not process it in time. Please try again.",
        wallClockMs: Date.now() - job.createdAt.getTime(),
        anthropicEndedAt: batch.ended_at ? new Date(batch.ended_at) : null,
        completedAt: new Date(),
        updatedAt: new Date(),
      }).where(eq(aiJobs.id, jobId));

      return NextResponse.json({
        status: "failed",
        error: "Analysis expired. Please try again.",
      });
    }

    // Fetch results (JSONL stream — for batch of 1, just one result).
    let resultMessage: Anthropic.Message | null = null;
    let resultError: string | null = null;

    for await (const entry of await anthropic.messages.batches.results(job.anthropicBatchId)) {
      if (entry.result.type === "succeeded") {
        resultMessage = entry.result.message;
      } else if (entry.result.type === "errored") {
        resultError = entry.result.error?.message ?? "Claude API error";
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

      return NextResponse.json({
        status: "failed",
        error: resultError ?? "Analysis failed. Please try again.",
      });
    }

    // ── Parse and validate the result ───────────────────────────────
    // Same logic as pipeline.ts runFeature() — extract text blocks,
    // check truncation, parse JSON, validate with Zod, apply transform.

    const textBlocks = resultMessage.content.filter(b => b.type === "text");
    const text = textBlocks.map(b => (b as { type: "text"; text: string }).text).join("");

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
    const transform = aiStructuredOutputTransforms["review"];
    const json = transform ? transform(rawJson) : rawJson;

    // Zod validation (defense-in-depth).
    const schema = aiResultSchemas["review"];
    const parseResult = schema.safeParse(json);
    const validatedResult = parseResult.success ? parseResult.data : json;

    // ── Cache the result ────────────────────────────────────────────

    await cacheAnalysis(job.contractId, job.docVersion, job.party as RedlineParty, {
      feature: "review",
      result: validatedResult,
      model: resultMessage.model,
      inputTokens: resultMessage.usage.input_tokens,
      outputTokens: resultMessage.usage.output_tokens,
      durationMs: Date.now() - job.createdAt.getTime(),  // Wall clock as proxy
      triggeredBy: job.triggeredBy,
      textHash: /* stored on job or recomputed */,
    });

    // ── Update job with latency metrics ─────────────────────────────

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
      jobId,
      batchId: job.anthropicBatchId,
      wallClockMs,
      anthropicProcessingMs,
      inputTokens: resultMessage.usage.input_tokens,
      outputTokens: resultMessage.usage.output_tokens,
    });

    // ── Return results ──────────────────────────────────────────────

    const cached = await getCachedAnalyses(
      job.contractId, job.docVersion, job.features as AiFeatureType[], job.party,
    );
    const results = formatCachedResults(cached);
    const anchorMap = await recomputeAnchorMap(job.contractId, job.features);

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
      event: "ai.batch.poll_error",
      jobId,
      error: err instanceof Error ? err.message : "Unknown",
    });

    return NextResponse.json({
      status: job.status,
      ...(isStale ? { warning: "Analysis is taking longer than usual" } : {}),
    });
  }
}
```

**Key design choice:** The polling endpoint is the one that fetches results from
Anthropic and caches them. This means:
- No background process needed
- The "processing" happens lazily when the client polls
- If no one polls, the batch completes on Anthropic's side and results are
  fetched on the next page load (mount-time cache check → job lookup → batch
  result fetch)

---

## Frontend Changes

### `useAiAnalysis.ts` — Review analysis trigger

Replace SSE stream reading with polling.

**Before:**
```typescript
const contentType = res.headers.get("Content-Type") ?? "";
const data = contentType.includes("text/event-stream")
  ? await readAnalyzeStream(res, controller.signal)
  : await res.json();
```

**After:**
```typescript
const data = await res.json();

// Cache hit or inline-only (no jobId) — handle immediately.
if (!data.jobId) {
  handleResults(data);
  return;
}

// Batch dispatch — show cached/inline results, poll for batch results.
if (data.cachedResults?.length) {
  renderPartialResults(data.cachedResults);
}

const result = await pollForResults(data.jobId, {
  interval: 10_000,           // Poll every 10s (batch is minutes-scale)
  clientTimeout: 1_800_000,   // 30 min UI-side safety net
  signal: controller.signal,
});
```

### `pollForResults()` helper

```typescript
async function pollForResults(
  jobId: string,
  options: { interval: number; clientTimeout: number; signal?: AbortSignal },
): Promise<{
  status: "complete" | "failed";
  docVersion?: string;
  results?: AiAnalysisResult[];
  errors?: AiAnalysisError[];
  anchorMap?: AnchorMap;
  error?: string;
  warning?: string;
}> {
  const deadline = Date.now() + options.clientTimeout;

  while (Date.now() < deadline) {
    if (options.signal?.aborted) throw new DOMException("Aborted", "AbortError");

    const res = await fetch(`/api/ai/jobs/${jobId}`, { signal: options.signal });
    if (!res.ok) throw new Error(`Poll failed: ${res.status}`);

    const data = await res.json();

    if (data.status === "complete" || data.status === "failed") {
      return data;
    }

    // Wait before next poll, respecting abort signal.
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, options.interval);
      options.signal?.addEventListener("abort", () => {
        clearTimeout(timer);
        reject(new DOMException("Aborted", "AbortError"));
      }, { once: true });
    });
  }

  return { status: "failed", error: "Analysis timed out" };
}
```

### Progress states during polling

```
"pending"    → "Preparing analysis..."
"processing" → "Analyzing contract — this may take a few minutes"
"complete"   → render finding cards
"failed"     → error toast with "Try again" button
warning      → amber banner: "Analysis is taking longer than usual"
```

---

## Happy Flows

### 1. Cache hit (unchanged)

```
0s    POST /api/ai/analyze { features: ["review"] }
      Route: auth → Yjs → cache check → HIT
      Return: 200 JSON { results, anchorMap }
1s    Client renders findings
```

### 2. Cache miss — batch API

```
0s    POST /api/ai/analyze { features: ["review"] }
0-2s  Route: auth → Yjs → cache MISS → extract → submit batch
      anthropic.messages.batches.create(...)
      INSERT INTO ai_jobs (status: "pending", batchId)
      Return: 202 { jobId, status: "pending" }

2s    Client receives { jobId }
      UI: skeleton + "Preparing analysis..."
      Client polls GET /api/ai/jobs/[jobId] every 10s

~12s  Poll: batch still processing → { status: "pending" }
~22s  Poll: batch processing → { status: "processing" }
      UI: "Analyzing contract — this may take a few minutes"

~5m   Poll: batch ended
      Polling endpoint:
        → anthropic.messages.batches.results(batchId)
        → Parse + validate JSON
        → cacheAnalysis() → writes to contract_ai_analyses
        → Update ai_jobs: status="complete", wallClockMs, anthropicProcessingMs
        → Return { status: "complete", results, anchorMap }

      Client: skeleton → finding cards
```

### 3. User closes tab, returns later

```
0-2s  Batch submitted, job created
10s   User closes tab. No more polling.

      Anthropic: still processing, doesn't know/care about client.
      Batch completes after ~5 min. Results sit in Anthropic's system.

      Later: user re-opens contract
      useAiAnalysis mount → GET /api/ai/cached → cache miss for review
      BUT: there's a pending/completed job row in ai_jobs

      Option A: mount hook checks for pending jobs, resumes polling
      Option B: first analyzeReview() call finds job, polls from there

      Either way: first poll of GET /api/ai/jobs/[jobId] fetches results
      from Anthropic → caches them → returns to client.
```

### 4. Re-analysis after document change

```
      User triggers review → batch submitted → results cached
      User edits document → docVersion changes
      User triggers review again → new cache miss → new batch → new job
      Old job remains in ai_jobs (historical, not served)
```

---

## Sad Flows

### 1. Anthropic batch API error (rate limit, service error)

```
0-2s  Route: anthropic.messages.batches.create() throws
      (rate limit, API error, network error)

      Route catches error:
        Return 500 { error: "Unable to start analysis. Please try again." }
        No job row created (nothing to clean up)

      Client: shows error toast with retry button
```

### 2. Batch request fails within Anthropic (Claude error)

```
~5m   Polling endpoint: batch.processing_status === "ended"
      batch.request_counts: { succeeded: 0, errored: 1 }

      Fetch results → entry.result.type === "errored"
      Update ai_jobs: status="failed", error="Claude API error"

      Client polls → receives error → retry button
```

### 3. Batch expires (24-hour timeout)

```
      Batch submitted but Anthropic never processes it (extreme load)
      After 24h: batch.request_counts.expired > 0

      Polling endpoint detects expiry:
        Update ai_jobs: status="expired", error="Analysis expired..."

      Client polls → receives error → retry button

      This should be extremely rare. If it happens consistently,
      switch to Fly.io worker fallback.
```

### 4. Anthropic API unreachable during polling

```
~30s  Client polls GET /api/ai/jobs/[jobId]
      Polling endpoint: anthropic.messages.batches.retrieve() throws

      Endpoint catches error, does NOT fail the job:
        Return { status: "pending" } (or "processing")
        Log: "ai.batch.poll_error"

      Next poll (10s later): retries automatically
      Self-healing — transient Anthropic outages don't kill the job
```

### 5. Duplicate analysis (race condition)

```
      User A and User B both click "Deep Analysis"
      Two batches submitted, two job rows created
      Both batches complete → both call cacheAnalysis()
      First write succeeds, second: ON CONFLICT DO NOTHING
      Both users get results. Cost: 2x tokens (acceptable)
```

### 6. Result validation fails (Zod schema mismatch)

```
~5m   Batch result fetched, JSON parsed
      Zod safeParse → failure (schema mismatch)

      Defense-in-depth: use raw JSON anyway (grammar-constrained output
      guarantees it matches the JSON Schema, Zod is just stricter)

      Log warning, cache the result, mark job complete
      This should never happen with correct schemas
```

### 7. Client polls after job was completed on a previous session

```
      User A triggers analysis, closes tab
      User B (same contract) opens the contract
      Mount hook: GET /api/ai/cached → cache miss (results not cached yet)

      User B clicks "Deep Analysis" → POST /analyze
      Route finds existing pending/processing job for same (contractId, docVersion)
      → Return existing jobId instead of creating a duplicate batch

      This prevents duplicate batch submissions for the same analysis.
```

---

## Deduplication: Preventing Duplicate Batches

When a user triggers analysis and there's already a pending/processing job for
the same `(contractId, docVersion, party)`, the route should return the existing
job's ID instead of submitting a new batch.

```typescript
// In analyze route, before submitting batch:

const existingJob = await db.query.aiJobs.findFirst({
  where: and(
    eq(aiJobs.contractId, contractId),
    eq(aiJobs.docVersion, docVersion),
    eq(aiJobs.party, callerParty),
    inArray(aiJobs.status, ["pending", "processing"]),
  ),
  orderBy: desc(aiJobs.createdAt),
});

if (existingJob) {
  return NextResponse.json(
    { jobId: existingJob.id, status: existingJob.status },
    { status: 202 },
  );
}
```

---

## Resuming Polling on Mount

When the user re-opens a contract, the mount hook should check for in-flight
jobs so polling resumes automatically.

```typescript
// In useAiAnalysis mount effect, after checking cached results:

// Check for in-flight jobs (user may have closed tab during analysis).
const jobRes = await fetch(`/api/contracts/${contractId}/ai/active-job`);
if (jobRes.ok) {
  const jobData = await jobRes.json();
  if (jobData.jobId) {
    // Resume polling for this job.
    setReviewStatus("loading");
    const result = await pollForResults(jobData.jobId, { ... });
    handleResults(result);
  }
}
```

**New endpoint:** `GET /api/contracts/[id]/ai/active-job` — returns the most
recent pending/processing job for this contract + party, or `null`.

---

## File Changes Summary

### New Files

| File | Purpose |
|------|---------|
| `packages/db/src/schema/ai-jobs.ts` | `ai_jobs` table schema + relations |
| `apps/web/app/api/ai/jobs/[jobId]/route.ts` | GET polling endpoint (fetches batch results lazily) |
| `apps/web/app/api/contracts/[contractId]/ai/active-job/route.ts` | GET active job for mount-time resume |

### Modified Files

| File | Change |
|------|--------|
| `apps/web/app/api/contracts/[id]/ai/analyze/route.ts` | Replace SSE with batch dispatch for review. Add deduplication check. |
| `apps/web/components/editor/hooks/useAiAnalysis.ts` | Replace SSE reader with `pollForResults()`. Add mount-time job resume. |
| `packages/db/src/schema/index.ts` | Export `aiJobs` table + relations |
| `packages/db/src/index.ts` | Re-export new schema |

### Deleted Code

| Code | Reason |
|------|--------|
| SSE `ReadableStream` block in `analyze/route.ts` (lines 386-516) | Replaced by batch dispatch |
| `readAnalyzeStream()` in `useAiAnalysis.ts` (lines 207-269) | Replaced by `pollForResults()` |
| SSE ping interval logic | No longer needed |

### Unchanged

| Code | Why |
|------|-----|
| `pipeline.ts` — `analyzeContract()` | Still used for inline features (triage, etc.) |
| `cache.ts` — `cacheAnalysis()` / `getCachedAnalyses()` | Same cache layer |
| `config.ts` — model, token, thinking config | Same config drives batch params |
| `extract.ts`, `hash.ts`, `prompts/*` | Unchanged |
| `schemas.ts` — Zod schemas + JSON schemas + transforms | Reused for batch result validation |
| `GET /api/ai/cached` route | Mount-time cache check, unchanged |
| `PATCH /api/ai/findings` route | Finding actions persistence, unchanged |

---

## Testing Strategy

### Layer 1: Unit Tests

**Batch dispatch (analyze route):**
- Cache hit → returns 200 JSON, no batch created
- Cache miss for review → submits batch, creates job, returns 202
- Cache miss for triage → runs inline, returns 200 (no batch)
- Deduplication: existing pending job → returns existing jobId, no new batch
- Anthropic batch create fails → returns 500, no job row
- Size check: >200k chars → returns 413, no batch

**Polling endpoint:**
- Pending job, batch still processing → returns { status: "pending" }
- Pending → processing transition (Anthropic started) → updates status
- Batch ended, succeeded → fetches results, caches, returns complete
- Batch ended, errored → marks job failed, returns error
- Batch expired → marks job expired, returns error
- Anthropic API error during poll → returns current status (self-healing)
- Stale warning (>25 min) → includes warning in response
- Completed job → returns cached results + anchorMap
- Unknown jobId → 404
- Unauthorized (no contract access) → 403

**Result processing:**
- Successful batch result → JSON parse + Zod validation + transform
- Truncated result (stop_reason: max_tokens) → marks job failed
- Empty text blocks → marks job failed

**Latency tracking:**
- wallClockMs computed correctly (completedAt - createdAt)
- anthropicProcessingMs computed from Anthropic timestamps
- Token usage recorded from batch result

### Layer 2: Frontend Tests

**useAiAnalysis changes:**
- analyzeReview() with 202 response → starts polling → receives results
- analyzeReview() with 200 response (cache hit) → no polling
- Poll receives "processing" → continues, updates UI status
- Poll receives "complete" → stops, renders findings
- Poll receives "failed" → stops, shows error toast
- Client timeout (30 min) → stops polling, shows message
- Abort (navigation) → cancels polling cleanly
- Mount-time job resume: pending job exists → starts polling automatically
- Mount-time: no active job + cache hit → loads cached results
- Mount-time: no active job + cache miss → idle state

### Layer 3: Integration Tests (mock Anthropic)

- Full round-trip: submit batch → poll → batch ends → results cached → returned
- Deduplication: two concurrent submits → one batch created
- Job resume: create job → simulate mount → polling resumes
- Expiry flow: batch expires → job marked expired → error returned

### Layer 4: Manual Smoke Tests

- Deploy to Vercel staging
- Trigger deep analysis on a real contract
- Verify results appear within expected timeframe
- Close tab during analysis → reopen → verify results load
- Check `ai_jobs` table for correct latency metrics
- Run latency dashboard query → verify data makes sense

---

## Migration / Rollout Plan

### Phase 1: Schema (additive, no impact)
1. Add `ai_jobs` table via Drizzle migration
2. Export from `packages/db`
3. Deploy migration

### Phase 2: Polling + resume endpoints (additive, no impact)
1. Create `GET /api/ai/jobs/[jobId]` route
2. Create `GET /api/contracts/[id]/ai/active-job` route
3. Deploy to Vercel

### Phase 3: Switch dispatch (breaking change — deploy together)
1. Update `analyze/route.ts` to submit batch for review feature
2. Update `useAiAnalysis.ts` to poll instead of SSE + add mount resume
3. Deploy to Vercel (frontend + API in same deploy)

**Feature flag option:** Check `process.env.USE_BATCH_API === "true"`. If not
set, fall back to existing SSE behavior. Allows gradual rollout.

### Phase 4: Cleanup
1. Remove `readAnalyzeStream()` from `useAiAnalysis.ts`
2. Remove SSE stream logic from `analyze/route.ts`
3. Remove ping interval code

---

## Observability

### Structured Log Events

| Event | When | Fields |
|-------|------|--------|
| `ai.batch.submitted` | Batch created successfully | jobId, batchId, features, markdownChars |
| `ai.batch.completed` | Results fetched and cached | jobId, batchId, wallClockMs, anthropicProcessingMs, tokens |
| `ai.batch.failed` | Batch errored or expired | jobId, batchId, error, wallClockMs |
| `ai.batch.poll_error` | Anthropic API error during poll | jobId, error |
| `ai.batch.deduplicated` | Existing job returned instead of new batch | jobId, contractId |

### Latency Monitoring

Track these metrics over time to decide whether batch API latency is acceptable:

- **Median wall clock time** — target: <10 min
- **p95 wall clock time** — target: <30 min
- **Queue delay** (wall clock - Anthropic processing) — measures Anthropic's queue congestion
- **Expiry rate** — should be ~0%. Any non-zero rate is concerning.
- **Batch-to-complete ratio** — how many batches actually reach "complete" vs "failed"/"expired"

### Fallback Decision Dashboard

```sql
-- Run weekly to decide whether to switch to Fly.io worker.

SELECT
  date_trunc('day', created_at) AS day,
  count(*) AS total,
  count(*) FILTER (WHERE status = 'complete') AS completed,
  count(*) FILTER (WHERE status = 'expired') AS expired,
  count(*) FILTER (WHERE status = 'failed') AS failed,
  percentile_cont(0.5) WITHIN GROUP (ORDER BY wall_clock_ms)
    FILTER (WHERE status = 'complete') AS median_ms,
  percentile_cont(0.95) WITHIN GROUP (ORDER BY wall_clock_ms)
    FILTER (WHERE status = 'complete') AS p95_ms,
  avg(anthropic_processing_ms)
    FILTER (WHERE status = 'complete') AS avg_anthropic_ms
FROM ai_jobs
WHERE created_at > now() - interval '7 days'
GROUP BY 1
ORDER BY 1;
```

---

## Future: Cross-User Batching

When volume justifies it, batch multiple users' analysis requests together:

1. User clicks "Deep Analysis" → job row created with status `"queued"`
2. A scheduled function (Vercel cron, every 60s) collects all `"queued"` jobs
3. Submits one batch with N requests (each with `custom_id = jobId`)
4. On batch completion, maps results back to individual jobs by `custom_id`

Benefits:
- Anthropic may process larger batches with higher priority
- Amortized API call overhead
- Still 50% cheaper tokens

This requires no schema changes — `ai_jobs` already supports it. Only the
dispatch and result-fetch logic changes.

---

## Future: Fly.io Worker Fallback

Full architecture plan at `docs/features/ai/worker-tdd.md`.

The switch requires:
- Deploy the worker to Fly.io (~1.5 days of work)
- Change dispatch in analyze route: batch API → HTTP POST to worker
- No client-side changes (same polling pattern, same `ai_jobs` table)

Trigger criteria documented in the PRD.
