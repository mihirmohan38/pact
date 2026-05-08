# PRD — AI Background Processing (Batch API + Fly.io Fallback)

**Feature:** Offload heavy Claude API calls to Anthropic's Message Batches API to bypass Vercel's 300s timeout
**Status:** Designed, not started
**Depends on:** Phase 7a AI pipeline (built)

---

## Problem

Vercel Hobby has a hard 300s (5 min) `maxDuration` limit on serverless functions.
Deep AI analysis — the `review` feature with adaptive thinking on 40+ page
contracts — can take 5-10+ minutes. The current SSE-with-pings workaround keeps
the HTTP connection alive but cannot extend past Vercel's process-level kill.

When Vercel kills the function mid-analysis:
- Claude tokens are wasted (billed but results never delivered)
- User sees a timeout error and must retry from scratch
- If the user closes the tab during SSE streaming, results are lost entirely

## Solution Strategy

**Primary (this phase): Claude Message Batches API.**
Submit the heavy Claude call as a batch of 1. Anthropic processes it
asynchronously with no timeout. Client polls for results. 50% cheaper tokens.
Zero new infrastructure. But time required is unbounded for now

**Fallback (if needed): Fly.io worker.**
If Anthropic's batch processing latency becomes unacceptable (consistently
>15 min), switch to a dedicated Fly.io worker that calls the real-time Claude
API with no timeout. Architecture plan at `docs/features/ai/worker-tdd.md`.

**Future optimization: Cross-user batching.**
When volume grows, batch multiple users' analysis requests into a single batch
call (up to 100k requests per batch). Further reduces cost through amortized
overhead and higher throughput priority.

## Scope

**In scope (this phase):**
- Deep analysis only (`review` feature) goes through batch API
- Job lifecycle tracking (`ai_jobs` table)
- Client polling with progress states
- Latency tracking and observability (wall clock, Anthropic processing time, queue delay)
- 50% token cost savings

**Out of scope (future phases):**
- Triage, quick scan, clause chat — fast enough for Vercel (<60s)
- Pre-signing checks — currently fast (Haiku model), stays on Vercel
- Cross-user batching (future optimization when volume justifies it)
- Fly.io worker fallback (documented, not built unless needed)
- SSE/WebSocket push notifications (polling is fine for this latency profile)
- Rate limiting (Phase 7b)

## User Experience

### Before (current)
1. User clicks "Deep Analysis"
2. Skeleton + "Analyzing contract..." message
3. SSE pings keep connection alive
4. After 5+ min: Vercel kills function → error toast → user retries
5. If user closes tab during analysis → results lost

### After (batch API)
1. User clicks "Deep Analysis"
2. Skeleton + "Analyzing your contract — this may take a few minutes"
3. Client polls every 10 seconds (invisible to user)
4. After 5-30 min: results appear (finding cards render)
5. If user closes tab during analysis → results still saved → appear on next visit
6. If user re-opens contract before analysis completes → polling resumes automatically

The key improvements:
- **Reliability:** analysis always completes, even on huge contracts
- **Resilience:** results persist regardless of client state
- **Cost:** 50% cheaper Claude API tokens

The tradeoff is latency — batch processing may take 5-30 minutes vs 2-8 minutes
for real-time. For deep analysis of legal contracts, this is acceptable.

## Cost

**Claude API tokens (50% cheaper):**

| | Real-time (current) | Batch API (new) |
|---|---|---|
| Sonnet input | $3 / MTok | $1.50 / MTok |
| Sonnet output | $15 / MTok | $7.50 / MTok |
| Per analysis (~50k input, ~15k output) | ~$0.375 | ~$0.1875 |
| 100 analyses/month | ~$37.50 | ~$18.75 |

**Infrastructure: $0.** No new compute, no new services. Just Anthropic API calls.

## Success Criteria

1. Deep analysis completes successfully on contracts that previously timed out
2. Results persist even when user closes tab mid-analysis
3. 50% reduction in Claude API token costs for deep analysis
4. Latency tracking shows median batch completion time
5. Clear signal (tracked metrics) for when to switch to Fly.io fallback
6. Cache hit path remains unchanged (instant JSON response, no batch)

## Decision Framework: When to Switch to Fly.io Worker

Monitor the `ai_jobs` latency metrics. Switch to the Fly.io worker if:
- Median `wallClockMs` exceeds 15 minutes consistently (7-day rolling)
- p95 `wallClockMs` exceeds 45 minutes
- Batch expiry rate (24-hour timeout) exceeds 1%
- User complaints about analysis latency become frequent

The Fly.io worker TDD is ready to implement (`docs/features/ai/worker-tdd.md`).
The switch requires no client-side changes — same polling pattern, same
`ai_jobs` table, same `GET /api/ai/jobs/[jobId]` endpoint. Only the dispatch
mechanism changes (batch API → HTTP to worker).
