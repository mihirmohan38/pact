# TDD — AI Worker Fallback (Fly.io Background Processing)

> **This is the FALLBACK plan.** The primary approach is the Claude Message
> Batches API (`docs/features/ai/batch-api-tdd.md`). Build this only if batch
> API latency becomes unacceptable (median wall clock >15 min, 7-day rolling).
> See PRD for decision criteria.

**Feature:** Offload heavy Claude API calls to a Fly.io background worker
**Status:** Designed, not started — fallback only
**PRD:** `docs/features/ai/worker-prd.md`
**Primary TDD:** `docs/features/ai/batch-api-tdd.md`
**Depends on:** Phase 7a AI pipeline (built), Fly.io account (exists — Hocuspocus)

---

## Technical Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Compute platform | Fly.io (existing account) | Already runs Hocuspocus. No new vendor. Scale-to-zero. No timeout limit. ~$0/month at our volume. |
| Dispatch mechanism | HTTP POST via `after()` | `after()` from `next/server` keeps Vercel function alive post-response for the dispatch fetch. No queue needed — worker is a synchronous HTTP handler. |
| Client delivery | Polling (3s interval) | Deep analysis takes 2-8 min. Polling is simple, reliable, and the UX is identical to streaming for this time scale. No WebSocket/SSE complexity. |
| Job tracking | `ai_jobs` table in Postgres | Thin lifecycle tracker. Results go to existing `contract_ai_analyses` cache table. One row per job, not per feature. |
| Worker auth | HMAC-SHA256 signed token | Same pattern as `collab-token.ts` / `apps/collab/src/auth.ts`. Worker never verifies user auth — Vercel already did that. HMAC proves the request came from our app. |
| Worker framework | Hono | ~14kb, built for edge/worker patterns. Faster and lighter than Express. |
| Shared code strategy | Direct import via esbuild | Worker imports `apps/web/lib/ai/pipeline.ts` etc. directly. esbuild resolves at build time. Extract to `packages/ai/` later if a third consumer appears. |
| Scope | `review` feature only | Only feature that exceeds Vercel's 300s. Triage, quick scan, clause chat, pre-signing all stay on Vercel. Easy to expand later by adding feature names to the dispatch condition. |

---

## Architecture

```
User clicks "Deep Analysis"
    │
    ▼
Frontend: useAiAnalysis.analyzeReview()
    │ POST /api/contracts/[id]/ai/analyze  { features: ["review"] }
    ▼
Vercel route handler (< 2s total):
  1. resolveContractAccess() — auth + party determination
  2. Fetch Yjs binary → hydrate Y.Doc → ProseMirror JSON
  3. Fetch redlines + comments (party-scoped visibility)
  4. Compute docVersion + textHash
  5. Check cache → if HIT, return JSON immediately (no worker)
  6. Extract Markdown + anchorMap
  7. Size check (reject >200k chars)
  8. INSERT INTO ai_jobs (status: "pending")
  9. Return { jobId, status: "pending" } to client
 10. after() → sign HMAC token → POST to pact-worker.fly.dev/analyze
    │                                           │
    ▼                                           ▼
Client receives { jobId }              Fly.io worker (no timeout):
  │                                      1. Verify HMAC token
  │ polls GET /api/ai/jobs/[id]          2. UPDATE ai_jobs SET status = 'running'
  │ every 3s                             3. analyzeContract() → Claude API
  │                                      4. cacheAnalysis() → Postgres
  ▼                                      5. UPDATE ai_jobs SET status = 'complete'
Client receives results                 6. Return 200
  → render finding cards
```

### Cache Hit Path (unchanged)

When the `review` feature is already cached for the current `docVersion`, the
Vercel route returns results as JSON immediately. No job is created, no worker
is involved. This path is identical to the current behavior.

### Feature Routing

Only `review` is dispatched to the worker. All other features continue to run
inline on Vercel. The dispatch condition in the analyze route:

```typescript
// Features that require the background worker (exceed Vercel's 300s limit).
const WORKER_FEATURES: AiFeatureType[] = ["review"];

const workerFeatures = missingFeatures.filter(f => WORKER_FEATURES.includes(f));
const inlineFeatures = missingFeatures.filter(f => !WORKER_FEATURES.includes(f));
```

If a request includes both worker and inline features (e.g., `["triage", "review"]`),
the inline features run on Vercel as today, and only the worker features are
dispatched. The job row tracks only the worker features. The client receives
inline results immediately and polls for worker results.

---

## Data Model

### New Table: `ai_jobs`

Tracks the lifecycle of a worker job. Deliberately thin — actual analysis results
live in the existing `contract_ai_analyses` cache table. This table exists only
to coordinate between the Vercel dispatcher and the Fly.io worker.

```typescript
// packages/db/src/schema/ai-jobs.ts

export const aiJobs = pgTable("ai_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),

  // The contract being analyzed.
  contractId: uuid("contract_id")
    .notNull()
    .references(() => contracts.id, { onDelete: "cascade" }),

  // Content hash at time of dispatch. Used to match results to the
  // correct cache key when the worker writes to contract_ai_analyses.
  docVersion: text("doc_version").notNull(),

  // Which party's perspective. Passed through to the pipeline.
  party: text("party").notNull().$type<RedlineParty>(),

  // Which features this job is processing (e.g., ["review"]).
  // JSONB array — allows future expansion to multiple worker features.
  features: jsonb("features").notNull().$type<AiFeatureType[]>(),

  // Job lifecycle: pending → running → complete | failed
  //   pending:  job created, dispatch sent to worker
  //   running:  worker picked up the job, Claude API call in progress
  //   complete: results written to cache, job finished successfully
  //   failed:   worker error, Claude error, or stale timeout
  status: text("status").notNull().default("pending")
    .$type<"pending" | "running" | "complete" | "failed">(),

  // Human-readable error message. Null on success.
  error: text("error"),

  // Per-feature error details for partial failures.
  // Same shape as FeatureError[] from pipeline.ts.
  featureErrors: jsonb("feature_errors").$type<{
    feature: string;
    error: string;
    code?: number;
  }[]>(),

  // Who triggered this analysis. Audit trail.
  triggeredBy: text("triggered_by").notNull(),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  index("idx_ai_jobs_contract").on(table.contractId),
  // Polling endpoint reads by (id, status). Covering index for fast polls.
  index("idx_ai_jobs_poll").on(table.id, table.status),
]);
```

**Why a separate table instead of columns on `contract_ai_analyses`?**

The cache table stores one row per `(contract, version, feature, party)`. A job
dispatches N features. Tracking job lifecycle on the cache rows would require
either a join across N rows or denormalized status — both worse than a clean
single row per job.

---

## Security: Worker Authentication

The worker is publicly accessible on Fly.io. Every request must be authenticated.

### Token Format

Same `base64url(JSON) + "." + hex(HMAC-SHA256)` pattern used by `collab-token.ts`.

```typescript
// apps/web/lib/ai/worker-token.ts  (Vercel-side, server-only)

export interface WorkerTokenPayload {
  jobId: string;
  contractId: string;
  features: AiFeatureType[];
  iat: number;  // issued-at (Unix seconds)
  exp: number;  // expiry (Unix seconds)
}

const TOKEN_TTL_SECONDS = 300;  // 5 minutes — generous for cold start + dispatch

export function createWorkerToken(
  payload: Omit<WorkerTokenPayload, "iat" | "exp">
): string {
  const secret = getWorkerSecret();
  const now = Math.floor(Date.now() / 1000);
  const full: WorkerTokenPayload = { ...payload, iat: now, exp: now + TOKEN_TTL_SECONDS };
  const encoded = Buffer.from(JSON.stringify(full)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("hex");
  return `${encoded}.${signature}`;
}
```

```typescript
// apps/worker/src/auth.ts  (Worker-side verification)

export function verifyWorkerToken(token: string): WorkerTokenPayload | null {
  // Same verify logic as apps/collab/src/auth.ts:
  //   1. Split on "."
  //   2. HMAC verify with timingSafeEqual
  //   3. Check expiry
  //   4. Validate required fields (jobId, contractId, features)
  //   5. Return payload or null
}
```

**Shared secret:** `WORKER_AUTH_SECRET` env var set on both Vercel and Fly.io.

The worker does NOT verify user auth or contract access — Vercel already did that
before dispatching. The HMAC token proves the request originated from our Vercel
app within the last 5 minutes.

---

## API Changes

### Modified: `POST /api/contracts/[id]/ai/analyze`

**Before:** Runs Claude inline via SSE stream. Returns `text/event-stream` for
cache misses.

**After:** For `review` feature cache misses, creates a job and dispatches to
the worker. Returns `application/json` with a `jobId` for the client to poll.

#### Response shapes

**Full cache hit (no worker, unchanged):**
```typescript
// 200 OK — application/json
{
  docVersion: string;
  results: AiAnalysisResult[];  // All requested features from cache
  errors: [];
  anchorMap?: AnchorMap;
}
```

**Cache miss with worker dispatch:**
```typescript
// 202 Accepted — application/json
{
  jobId: string;
  status: "pending";
  // Inline features that completed immediately (e.g., triage from cache)
  cachedResults?: AiAnalysisResult[];
}
```

**Cache miss without worker (inline features only, e.g., triage):**
```typescript
// 200 OK — application/json
// Same as today — run inline, return results
{
  docVersion: string;
  results: AiAnalysisResult[];
  errors: AiAnalysisError[];
}
```

### New: `GET /api/ai/jobs/[jobId]`

Polling endpoint. Client calls every 3 seconds until status is terminal.

**File:** `apps/web/app/api/ai/jobs/[jobId]/route.ts`

**Auth:** Uses `resolveContractAccess()` — the job's `contractId` determines access.
A user can only poll jobs for contracts they have access to.

#### Response shapes

```typescript
// Job pending (worker hasn't picked it up yet)
{ status: "pending" }

// Job running (worker is processing)
{ status: "running" }

// Job complete (results in cache)
{
  status: "complete";
  docVersion: string;
  results: AiAnalysisResult[];
  errors: AiAnalysisError[];     // Per-feature errors (partial failures)
  anchorMap?: AnchorMap;
}

// Job failed
{
  status: "failed";
  error: string;                 // Human-readable error message
  errors?: AiAnalysisError[];    // Per-feature error details
}
```

**Stale job detection:** If a job has status `"pending"` and
`now - createdAt > 15 minutes`, the endpoint returns `status: "failed"` with
error `"Analysis timed out. Please try again."`. This catches the case where
the worker crashed without updating the job row.

#### Implementation

```typescript
// Pseudocode for GET /api/ai/jobs/[jobId]

export async function GET(request, { params }) {
  const { jobId } = await params;

  const job = await db.query.aiJobs.findFirst({
    where: eq(aiJobs.id, jobId),
  });
  if (!job) return NextResponse.json({ error: "Job not found" }, { status: 404 });

  // Auth: verify the caller has access to this contract.
  const access = await resolveContractAccess(job.contractId);
  if ("error" in access) return access.error;

  // Stale job timeout: pending jobs older than 15 min are considered dead.
  const STALE_TIMEOUT_MS = 15 * 60 * 1000;
  if (
    job.status === "pending" &&
    Date.now() - job.createdAt.getTime() > STALE_TIMEOUT_MS
  ) {
    return NextResponse.json({
      status: "failed",
      error: "Analysis timed out. Please try again.",
    });
  }

  // Pending or running — no results yet.
  if (job.status === "pending" || job.status === "running") {
    return NextResponse.json({ status: job.status });
  }

  // Failed — return error details.
  if (job.status === "failed") {
    return NextResponse.json({
      status: "failed",
      error: job.error ?? "Analysis failed",
      errors: job.featureErrors ?? [],
    });
  }

  // Complete — fetch cached results and recompute anchorMap.
  const cached = await getCachedAnalyses(
    job.contractId, job.docVersion, job.features, job.party
  );

  const results = [...cached.entries()].map(([feature, analysis]) => ({
    feature,
    analysisId: analysis.id,
    result: analysis.result,
    model: analysis.model,
    inputTokens: analysis.inputTokens,
    outputTokens: analysis.outputTokens,
    durationMs: analysis.durationMs,
    cached: false,
    stale: false,
    createdAt: analysis.createdAt?.toISOString() ?? null,
    findingActions: analysis.findingActions ?? null,
  }));

  // Recompute anchorMap (ephemeral, same as cache hit path in analyze route).
  let anchorMap: AnchorMap | undefined;
  if (job.features.includes("review") || job.features.includes("pre_signing")) {
    // ... same extraction logic as analyze route lines 246-275
    anchorMap = recomputedAnchors;
  }

  return NextResponse.json({
    status: "complete",
    docVersion: job.docVersion,
    results,
    errors: job.featureErrors ?? [],
    ...(anchorMap ? { anchorMap } : {}),
  });
}
```

### New: Worker Endpoint `POST /analyze`

**File:** `apps/worker/src/routes/analyze.ts`

**Auth:** HMAC token in `Authorization: Bearer <token>` header.

#### Request body

```typescript
{
  // The pre-extracted Markdown + metadata from the Vercel route.
  // Sent as payload to avoid re-hydrating Yjs on the worker.
  markdown: string;
  metadata: {
    contractType: string | null;
    wordCount: number;
    clauseCount: number;
    redlineCount: number;
    commentCount: number;
  };
  // Pipeline parameters
  callerParty: "internal" | "counterparty";
  partyNames?: { internal: string; counterparty: string };
  definedTerms?: { internal: string; counterparty: string };
  textHash: string;
  triggeredBy: string;
}
```

**Why send markdown instead of contractId?**

The worker doesn't need Yjs hydration, DB access for redlines/comments, or
the extraction step. Vercel already did all that work (<2s). Sending the
pre-extracted markdown:
- Avoids duplicating the extraction logic in the worker
- Means the worker only needs `@pact/db` for cache writes (not reads)
- Reduces the worker's DB surface area (fewer queries = less attack surface)
- Eliminates the need to fetch Yjs binaries on Fly.io (they can be large)

#### Implementation

```typescript
// Pseudocode for POST /analyze

app.post("/analyze", async (c) => {
  // 1. Verify HMAC token
  const token = c.req.header("Authorization")?.replace("Bearer ", "");
  const payload = verifyWorkerToken(token);
  if (!payload) return c.json({ error: "Unauthorized" }, 401);

  const { jobId, contractId, features } = payload;
  const body = await c.req.json();

  // 2. Mark job as running
  await db.update(aiJobs)
    .set({ status: "running", updatedAt: new Date() })
    .where(eq(aiJobs.id, jobId));

  try {
    // 3. Run the pipeline (no timeout)
    const pipeline = await analyzeContract({
      contractId,
      docVersion: /* from token or body */,
      markdown: body.markdown,
      metadata: body.metadata,
      features,
      triggeredBy: body.triggeredBy,
      callerParty: body.callerParty,
      ...(body.partyNames ? { partyNames: body.partyNames } : {}),
      ...(body.definedTerms ? { definedTerms: body.definedTerms } : {}),
    });

    // 4. Cache results
    for (const result of pipeline.results) {
      await cacheAnalysis(contractId, payload.docVersion, body.callerParty, {
        feature: result.feature,
        result: result.result,
        model: result.model,
        inputTokens: result.inputTokens,
        outputTokens: result.outputTokens,
        durationMs: result.durationMs,
        triggeredBy: body.triggeredBy,
        textHash: body.textHash,
      });
    }

    // 5. Mark job complete
    await db.update(aiJobs)
      .set({
        status: "complete",
        featureErrors: pipeline.errors.length > 0 ? pipeline.errors : null,
        updatedAt: new Date(),
        completedAt: new Date(),
      })
      .where(eq(aiJobs.id, jobId));

    return c.json({ ok: true });

  } catch (err) {
    // 6. Mark job failed
    await db.update(aiJobs)
      .set({
        status: "failed",
        error: err instanceof Error ? err.message : "Unknown error",
        updatedAt: new Date(),
        completedAt: new Date(),
      })
      .where(eq(aiJobs.id, jobId));

    return c.json({ error: "Analysis failed" }, 500);
  }
});
```

---

## Dispatch Logic (Vercel Side)

The analyze route's SSE stream logic (lines 386-516) is replaced with job
creation + dispatch via `after()`.

```typescript
// Pseudocode — replaces the SSE ReadableStream block in analyze/route.ts

import { after } from "next/server";

// ... existing auth, Yjs hydration, cache check, extraction ...

// ── Only review goes to worker. Other features run inline. ─────────

const WORKER_FEATURES: AiFeatureType[] = ["review"];
const workerFeatures = missingFeatures.filter(f => WORKER_FEATURES.includes(f));
const inlineFeatures = missingFeatures.filter(f => !WORKER_FEATURES.includes(f));

// Run inline features on Vercel (fast features like triage).
let inlineResults: FeatureResult[] = [];
let inlineErrors: FeatureError[] = [];
if (inlineFeatures.length > 0) {
  const pipeline = await analyzeContract({
    ...pipelineArgs,
    features: inlineFeatures,
  });
  inlineResults = pipeline.results;
  inlineErrors = pipeline.errors;
  // Cache inline results
  for (const r of pipeline.results) {
    await cacheAnalysis(contractId, docVersion, callerParty, { ...r, textHash });
  }
}

// If no worker features needed, return inline results + cached results.
if (workerFeatures.length === 0) {
  return NextResponse.json({
    docVersion,
    results: [...cachedResults, ...inlineResults.map(toApiResult)],
    errors: inlineErrors,
    ...(includeAnchors ? { anchorMap } : {}),
    ...(sizeWarning ? { warning: sizeWarning } : {}),
  });
}

// ── Dispatch worker features ────────────────────────────────────────

// Create job row.
const [job] = await db.insert(aiJobs).values({
  contractId,
  docVersion,
  party: callerParty,
  features: workerFeatures,
  triggeredBy: context.session.user.id,
}).returning({ id: aiJobs.id });

// Dispatch to worker via after() — runs after response is sent,
// Vercel keeps the function alive for this callback.
after(async () => {
  const token = createWorkerToken({
    jobId: job.id,
    contractId,
    features: workerFeatures,
  });

  const workerUrl = process.env.WORKER_URL;  // e.g. "https://pact-worker.fly.dev"

  try {
    const res = await fetch(`${workerUrl}/analyze`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`,
      },
      body: JSON.stringify({
        markdown,
        metadata,
        callerParty,
        ...(contractPartyNames ? { partyNames: contractPartyNames } : {}),
        ...(definedTerms ? { definedTerms } : {}),
        textHash,
        triggeredBy: context.session.user.id,
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "Unknown error");
      log.error({ event: "ai.worker.dispatch_failed", status: res.status, body });
      await db.update(aiJobs)
        .set({ status: "failed", error: `Worker error: ${res.status}`, updatedAt: new Date() })
        .where(eq(aiJobs.id, job.id));
    }
  } catch (err) {
    log.error({
      event: "ai.worker.dispatch_failed",
      error: err instanceof Error ? err.message : "Network error",
    });
    await db.update(aiJobs)
      .set({ status: "failed", error: "Worker unreachable", updatedAt: new Date() })
      .where(eq(aiJobs.id, job.id));
  }
});

// Return 202 with jobId for client to poll.
return NextResponse.json(
  {
    jobId: job.id,
    status: "pending" as const,
    // Include any inline + cached results the client can show immediately.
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

// Full cache hit or inline-only result (no jobId).
if (!data.jobId) {
  // Handle results immediately (unchanged from cache hit path).
  return;
}

// Worker dispatch — show cached/inline results immediately, poll for worker results.
if (data.cachedResults?.length) {
  renderPartialResults(data.cachedResults);
}

// Poll for worker completion.
const result = await pollForResults(data.jobId, {
  interval: 3000,
  clientTimeout: 600_000,  // 10 min UI-side safety net
  signal: controller.signal,
});
```

### New: `pollForResults()` helper

```typescript
// apps/web/components/editor/hooks/useAiAnalysis.ts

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

    // Wait before next poll. Use a promise that respects the abort signal.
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

### Status updates during polling

The polling endpoint returns `status: "pending"` or `"running"`. The hook can
use this to show progress:

- `pending` → "Preparing analysis..."
- `running` → "Analyzing contract..." (Claude is working)
- `complete` → render results
- `failed` → error toast with retry button

---

## Happy Flows

### 1. Cache hit (unchanged — no worker involved)

```
0s    POST /api/ai/analyze { features: ["review"] }
      Route: auth → Yjs → cache check → HIT
      Return: 200 JSON { results, anchorMap }
1s    Client renders findings immediately
```

### 2. Cache miss — deep analysis via worker

```
0s    POST /api/ai/analyze { features: ["review"] }
0-2s  Route: auth → Yjs → cache check → MISS → extract markdown
      INSERT INTO ai_jobs (status: "pending")
      Return: 202 { jobId, status: "pending" }
      after() → POST to pact-worker.fly.dev/analyze

2s    Client receives { jobId }
      UI: skeleton + "Preparing analysis..."
      Client starts polling GET /api/ai/jobs/[jobId] every 3s

2-5s  Fly.io machine wakes (cold start ~2-3s)
      Worker verifies HMAC token
      Worker: UPDATE ai_jobs SET status = 'running'
      Next poll: client receives { status: "running" }
      UI: "Analyzing contract..."

5-300s Worker: analyzeContract() → Claude API (no timeout)
       Claude returns findings
       Worker: cacheAnalysis() → writes to contract_ai_analyses
       Worker: UPDATE ai_jobs SET status = 'complete', completedAt = now()

~300s  Next poll: client receives { status: "complete", results, anchorMap }
       UI: skeleton → finding cards
```

### 3. Mixed request — triage (inline) + review (worker)

```
0s    POST /api/ai/analyze { features: ["triage", "review"] }
0-2s  Route: triage → runs inline on Vercel (fast, ~30s... but wait,
      this case actually won't happen — triage and review are triggered
      by separate functions in useAiAnalysis: analyze() vs analyzeReview().
      Including for completeness if future code combines them.)

      Return: 202 { jobId, cachedResults: [triageResult] }

2s    Client renders triage results immediately
      Client polls for review results
      ... (same as flow 2)
```

### 4. User closes tab during analysis

```
0-2s  Dispatch happens (same as flow 2)
2s    Client receives jobId, starts polling
60s   User closes the tab

      Worker: still running, doesn't know client left
      Worker: finishes analysis → writes to contract_ai_analyses + ai_jobs

      Later: user reopens contract
      useAiAnalysis mount hook → GET /api/ai/cached?includeAnchors=true
      Cache hit → results load instantly
      (No re-analysis needed)
```

---

## Sad Flows

### 1. Worker unreachable (Fly.io down, network error)

```
0-2s  Route: creates job → dispatches via after()
      Return: 202 { jobId }

2s    after() callback: fetch("pact-worker.fly.dev/analyze") throws
      Log: "ai.worker.dispatch_failed" with error details
      UPDATE ai_jobs SET status = 'failed', error = 'Worker unreachable'

~5s   Client polls → receives { status: "failed", error: "Analysis service
      temporarily unavailable. Please try again." }
      UI: error toast with "Try again" button
```

**Recovery:** User clicks "Try again" → new job created, new dispatch.

### 2. Claude API error (rate limit, 500, context too long)

```
5-60s  Worker: analyzeContract() → Promise.allSettled()
       review feature: REJECTED (429 rate limit)

       Worker: no results to cache
       Worker: UPDATE ai_jobs SET
         status = 'failed',
         error = 'Rate limited by Claude API. Please try again shortly.',
         featureErrors = [{"feature":"review","error":"Rate limited","code":429}]

       Client polls → receives error → shows message with retry
```

### 3. Worker crashes mid-analysis (OOM, unhandled exception)

```
5s     Worker starts analyzeContract()
60s    Worker: OOM kill or unhandled exception → process dies
       No DB update — job row stays status: "pending"
       Fly.io restarts the machine (but the original request is gone)

2-15m  Client polls every 3s
       Polling endpoint checks: job.status === "pending" && age > 15 min
       Returns { status: "failed", error: "Analysis timed out. Please try again." }

       UI: error toast with retry button
```

**Additional safety net:** Client-side timeout at 10 minutes. If the client has
been polling for 10 min without a terminal status, it stops polling and shows
"Analysis is taking longer than expected. Please try again."

### 4. DB write fails after Claude success

```
60-300s  Worker: analyzeContract() → SUCCESS (Claude returned findings)
         Worker: cacheAnalysis() → Postgres connection error

         Retry once (transient connection issue):
           If retry succeeds → proceed to mark job complete
           If retry fails →
             UPDATE ai_jobs SET status = 'failed',
               error = 'Failed to save results. Please try again.'
             Log: "ai.worker.cache_write_failed"

         Client polls → receives failure → retry button
```

**Note:** If the job status UPDATE itself fails (Postgres fully down), the job
stays `"pending"` and the stale timeout (Sad Flow 3) catches it.

### 5. Worker returns non-200 (validation error, internal error)

```
2-5s   Worker: HMAC verification fails → 401
       OR: missing required fields → 400
       OR: internal exception → 500

       after() callback: receives non-200 response
       UPDATE ai_jobs SET status = 'failed',
         error = 'Worker returned error: {status}'
       Log: "ai.worker.dispatch_failed" with status + body

       Client polls → receives failure → error message
```

### 6. Duplicate analysis (race condition)

```
       User A and User B both click "Deep Analysis" at the same time

       Vercel creates two job rows (different jobIds)
       Vercel dispatches two requests to the worker

       Worker processes both in parallel (Node.js I/O concurrency)
       Both call cacheAnalysis():
         First write: succeeds
         Second write: ON CONFLICT DO NOTHING (existing behavior)

       Both job rows marked "complete"
       Both users receive results from the same cached row

       Cost: 2x Claude API tokens (acceptable; rate limiting deferred to Phase 7b)
```

### 7. Document changes while analysis is in progress

```
0s     User A triggers review analysis → job dispatched
30s    User A (or User B) edits the document → docVersion changes
300s   Worker completes → caches results under the OLD docVersion

       User A polls → receives results
       Results are technically stale (document changed since analysis started)

       On next page load:
         useAiAnalysis mount → GET /api/ai/cached
         Exact docVersion miss → staleness fallback
         textHash comparison → stale: true
         UI: amber "Document changed since last review" banner + "Re-analyze"
```

This is existing behavior — the staleness system handles it correctly. No
change needed.

---

## Worker App Structure

```
apps/worker/
├── src/
│   ├── server.ts                # Hono HTTP server (~80 lines)
│   ├── auth.ts                  # HMAC token verification
│   └── routes/
│       └── analyze.ts           # POST /analyze handler
├── Dockerfile                   # Same pattern as apps/collab/Dockerfile
├── fly.toml                     # Separate Fly.io app: "pact-worker"
├── esbuild.config.mjs           # Bundle to single .cjs (same as collab)
├── package.json
└── tests/
    ├── auth.test.ts             # HMAC token tests
    └── analyze.test.ts          # Handler tests (mocked pipeline)
```

### `server.ts` — Worker entry point

```typescript
// Pseudocode

import { Hono } from "hono";
import { logger } from "hono/logger";
import { analyzeRoute } from "./routes/analyze";

const app = new Hono();

app.use("*", logger());

// Health check — Fly.io liveness probe
app.get("/health", (c) => c.json({ status: "ok", uptime: process.uptime() }));

// Analysis endpoint
app.route("/", analyzeRoute);

// Start server
const port = parseInt(process.env.WORKER_PORT ?? "3100");
console.log(`Worker listening on port ${port}`);
export default { port, fetch: app.fetch };
```

### Fly.io Configuration

```toml
# apps/worker/fly.toml

app = "pact-worker"
primary_region = "iad"              # Same region as pact-collab + Postgres

[build]
  dockerfile = "apps/worker/Dockerfile"

[http_service]
  internal_port = 3100
  force_https = true
  auto_stop_machines = "stop"       # $0 when idle
  auto_start_machines = true        # Wake on request (~2-3s cold start)
  min_machines_running = 0

[http_service.concurrency]
  type = "requests"
  soft_limit = 10                   # 10+ concurrent → Fly.io starts second machine
  hard_limit = 20

# Generous timeouts: Claude calls can take 5-10 min.
# Default Fly.io proxy timeout is 60s — must increase.
[http_service.http_options]
  idle_timeout = 900                # 15 min (seconds). Covers worst-case Claude call.

[[vm]]
  size = "shared-cpu-1x"
  memory = "512mb"                  # Headroom for large JSON payloads
```

### Dockerfile

```dockerfile
# apps/worker/Dockerfile
# Same pattern as apps/collab/Dockerfile

FROM node:20-alpine AS base
RUN corepack enable pnpm

WORKDIR /app

# Install dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/worker/package.json ./apps/worker/
COPY apps/web/package.json ./apps/web/
COPY packages/db/package.json ./packages/db/
COPY packages/logger/package.json ./packages/logger/
COPY packages/types/package.json ./packages/types/
RUN pnpm install --frozen-lockfile

# Copy source
COPY packages/ ./packages/
COPY apps/worker/ ./apps/worker/
COPY apps/web/lib/ai/ ./apps/web/lib/ai/

# Build workspace deps
RUN pnpm --filter @pact/logger build
RUN pnpm --filter @pact/types build
RUN pnpm --filter @pact/db build

# Bundle
RUN pnpm --filter @pact/worker run build:bundle

EXPOSE 3100
CMD ["node", "apps/worker/dist/server.bundle.cjs"]
```

**Note:** The Dockerfile copies `apps/web/lib/ai/` into the build context so
esbuild can resolve imports from the pipeline code. Only the AI library code
is included — not the full web app.

### esbuild config

```javascript
// apps/worker/esbuild.config.mjs
// Same pattern as apps/collab/esbuild.config.mjs

import { build } from "esbuild";

await build({
  entryPoints: ["src/server.ts"],
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  outfile: "dist/server.bundle.cjs",
  external: ["pg-native"],
  logLevel: "info",
});
```

---

## Environment Variables

### Vercel (new)

| Variable | Value | Purpose |
|---|---|---|
| `WORKER_URL` | `https://pact-worker.fly.dev` | Worker dispatch target |
| `WORKER_AUTH_SECRET` | Random 64-char hex string | HMAC signing key |

### Fly.io Worker (new app)

| Variable | Value | Purpose |
|---|---|---|
| `DATABASE_URL` | Same as Vercel | Shared Postgres connection |
| `ANTHROPIC_API_KEY` | Same as Vercel | Claude API access |
| `WORKER_AUTH_SECRET` | Same as Vercel | HMAC verification |
| `SENTRY_DSN` | Worker-specific DSN | Error tracking |
| `WORKER_PORT` | `3100` (default) | HTTP listen port |

---

## File Changes Summary

### New Files

| File | Purpose |
|------|---------|
| `packages/db/src/schema/ai-jobs.ts` | `ai_jobs` table schema |
| `apps/web/app/api/ai/jobs/[jobId]/route.ts` | GET polling endpoint |
| `apps/web/lib/ai/worker-token.ts` | HMAC token creation (server-only) |
| `apps/worker/src/server.ts` | Hono HTTP server entry point |
| `apps/worker/src/auth.ts` | HMAC token verification |
| `apps/worker/src/routes/analyze.ts` | POST /analyze handler |
| `apps/worker/fly.toml` | Fly.io app config |
| `apps/worker/Dockerfile` | Docker build |
| `apps/worker/esbuild.config.mjs` | esbuild bundler config |
| `apps/worker/package.json` | Dependencies |
| `apps/worker/tsconfig.json` | TypeScript config |
| `apps/worker/tests/auth.test.ts` | HMAC token tests |
| `apps/worker/tests/analyze.test.ts` | Handler tests |

### Modified Files

| File | Change |
|------|--------|
| `apps/web/app/api/contracts/[id]/ai/analyze/route.ts` | Replace SSE stream with job dispatch for review feature. Inline features unchanged. |
| `apps/web/components/editor/hooks/useAiAnalysis.ts` | Replace SSE reader with polling. Add `pollForResults()`. |
| `packages/db/src/schema/index.ts` | Export `aiJobs` table + relations |
| `packages/db/src/index.ts` | Re-export new schema |
| `pnpm-workspace.yaml` | Add `apps/worker` to workspace (if not already glob-matched) |

### Deleted Code

| Code | Reason |
|------|--------|
| SSE `ReadableStream` block in `analyze/route.ts` (lines 386-516) | Replaced by job dispatch + `after()` |
| `readAnalyzeStream()` in `useAiAnalysis.ts` (lines 207-269) | Replaced by `pollForResults()` |
| SSE ping interval logic in `analyze/route.ts` (lines 396-402) | No longer needed |
| SSE-related response headers (`text/event-stream`, etc.) | No longer returned |

### Unchanged

| Code | Why |
|------|-----|
| `pipeline.ts` — `analyzeContract()` | Reused as-is by the worker |
| `cache.ts` — `cacheAnalysis()` / `getCachedAnalyses()` | Same cache layer |
| `config.ts` — model, token, thinking config | Unchanged |
| `extract.ts`, `hash.ts`, `prompts/*` | Unchanged |
| `GET /api/ai/cached` route | Mount-time cache check, unchanged |
| `PATCH /api/ai/findings` route | Finding actions persistence, unchanged |
| Cache hit path in analyze route | Still returns JSON immediately |

---

## Testing Strategy

### Layer 1: Unit Tests (apps/worker)

**`auth.test.ts` — HMAC token verification:**
- Valid token with correct secret → returns payload
- Expired token → returns null
- Tampered payload (modified after signing) → returns null
- Wrong secret → returns null
- Malformed token (no dot, bad base64, invalid JSON) → returns null
- Missing required fields (no jobId, no contractId) → returns null

**`analyze.test.ts` — Handler logic (mocked pipeline):**
- Valid request → calls analyzeContract → caches results → updates job → 200
- Missing auth header → 401
- Invalid token → 401
- Pipeline returns partial results (some features fail) → caches successes, records errors, marks complete
- Pipeline throws (Claude API down) → marks job failed with error message
- Cache write fails → retries once → marks failed if retry fails
- Job status updates: pending → running → complete (verify DB writes)

### Layer 2: Unit Tests (apps/web)

**`worker-token.test.ts` — Token creation:**
- createWorkerToken produces valid format (base64url.hex)
- Token contains correct payload fields
- Token expires after TTL

**`analyze-route.test.ts` — Dispatch logic:**
- Cache hit → returns 200 JSON, no job created
- Cache miss for review → creates job, returns 202 with jobId
- Cache miss for triage → runs inline, returns 200 (no worker)
- Mixed features → inline results + job dispatch
- after() dispatch failure → job marked failed

**`polling-route.test.ts` — `GET /api/ai/jobs/[jobId]`:**
- Pending job → returns { status: "pending" }
- Running job → returns { status: "running" }
- Complete job → returns results + anchorMap
- Failed job → returns error message
- Stale pending job (>15 min) → returns failed
- Unknown jobId → 404
- Unauthorized (no contract access) → 403

**`useAiAnalysis.test.ts` — Polling behavior:**
- analyzeReview() with 202 response → starts polling → receives results
- analyzeReview() with 200 response (cache hit) → no polling
- Polling receives "running" → continues polling
- Polling receives "complete" → stops, renders results
- Polling receives "failed" → stops, shows error
- Client timeout (10 min) → stops polling, shows timeout message
- Abort (user navigates away) → cancels polling
- Partial cached results rendered immediately while polling continues

### Layer 3: Integration Tests

- Full round-trip: Vercel dispatch → worker processes → poll → results
  (Requires running worker + real Postgres; mock Claude)
- Worker cold start latency measurement
- Concurrent dispatches: two jobs for same contract complete without conflict

### Layer 4: Manual Smoke Tests

- Deploy worker to Fly.io staging
- Trigger deep analysis on a large contract (40+ pages)
- Verify results appear after 2-8 minutes
- Close tab during analysis → reopen → verify results loaded from cache
- Trigger analysis with Claude API key disabled → verify error flow

---

## Performance Estimates

| Metric | Value |
|---|---|
| Vercel route response time (dispatch) | <2s |
| Worker cold start (Fly.io auto-start) | 2-3s |
| Claude API call (review, 8-page MSA) | 60-120s |
| Claude API call (review, 40-page contract) | 180-480s |
| Cache write | <100ms |
| Polling round-trip | <200ms |
| Total user-perceived latency (8-page) | 65-125s |
| Total user-perceived latency (40-page) | 185-485s |

---

## Migration / Rollout Plan

### Phase 1: Deploy worker (additive, no impact)
1. Create `apps/worker` directory with server, auth, routes
2. Add `ai_jobs` table via Drizzle migration
3. Deploy worker to Fly.io (`fly apps create pact-worker && fly deploy`)
4. Set secrets on Fly.io
5. Verify health endpoint: `curl https://pact-worker.fly.dev/health`

### Phase 2: Add polling endpoint (additive, no impact)
1. Create `GET /api/ai/jobs/[jobId]` route
2. Create `worker-token.ts` (server-only)
3. Set `WORKER_URL` and `WORKER_AUTH_SECRET` on Vercel
4. Deploy to Vercel

### Phase 3: Switch analyze route (breaking change — deploy together)
1. Update `analyze/route.ts` to dispatch review to worker
2. Update `useAiAnalysis.ts` to poll instead of SSE
3. Deploy Vercel (frontend + API change in same deploy)

### Phase 4: Cleanup
1. Remove `readAnalyzeStream()` from `useAiAnalysis.ts`
2. Remove SSE stream logic from `analyze/route.ts`
3. Remove SSE-related comments and tech debt notes

Steps 1-2 are purely additive. Step 3 is the switchover. Can be feature-flagged
(check `process.env.WORKER_URL` — if not set, fall back to inline execution)
for a gradual rollout.

---

## Future Considerations

- **pg-boss (Phase 7):** When the worker grows beyond AI (email, PDF export),
  switch from HTTP dispatch to a pg-boss job queue. The worker becomes a
  long-running process that polls pg-boss. `ai_jobs` table can be replaced
  by pg-boss's built-in job table.

- **Rate limiting (Phase 7b):** Count pending/running jobs per org in `ai_jobs`.
  Reject new requests when quota exceeded.

- **WebSocket push:** If polling latency matters (it doesn't for 2-8 min
  analysis), broadcast a "analysis-complete" event via Hocuspocus stateless
  message relay. Worker → POST to collab server → broadcast to clients.

- **Additional worker features:** To route more features through the worker,
  add their names to `WORKER_FEATURES` array. No other code changes needed.

- **Shared package extraction:** If a third consumer of the AI pipeline code
  appears, extract `apps/web/lib/ai/` to `packages/ai/`. For now, direct
  import via esbuild is simpler.
