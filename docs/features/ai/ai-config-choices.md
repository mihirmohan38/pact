# AI Configuration Choices

This document records every non-obvious AI configuration decision, the alternatives
we tested, the data behind the choice, and when to revisit. It is the source of truth
for "why is the config set this way?" questions.

Config lives in: `apps/web/lib/ai/config.ts`
Pipeline lives in: `apps/web/lib/ai/pipeline.ts`

---

## 1. Model Selection

**Choice:** `claude-sonnet-4-6` for all analysis features except translation (`claude-haiku-4-5-20251001`).

**Why:** Sonnet 4.6 is the best quality/latency tradeoff for legal analysis. Opus would
improve quality marginally but at 5-10x the cost and latency. Haiku is too shallow for
nuanced contract review but fine for simple transforms like plain-English translation.

**Revisit when:** A new Sonnet or Opus model ships, or if Haiku quality improves enough
for simpler features (risk, one_sided).

---

## 2. Extended Thinking

**Choice:** Disabled for review. No `budget_tokens`, no thinking block.

**Tested on:** 2026-03-11, 8-page MSA (prime broker agreement), Sonnet 4.6, structured output ON.

| Config | Pipeline (s) | Findings | Quality Notes |
|--------|-------------|----------|---------------|
| budget=5000, effort=medium | 198 | 11 | Good, 1 duplicate finding (same anchor ¶2 twice) |
| budget=1024, effort=medium | 245 | — | Slower than baseline — tiny budget + medium effort = worst of both |
| budget=1024, effort=low | 173 | 18 | Verbose, 6 anchor-less missing-clause findings, some overlap |
| **no thinking, effort=low** | **94** | **10-15** | **Best: concise, no duplicates, correct schema, all key issues found** |

**Key finding:** Extended thinking *hurts* contract review on Sonnet 4.6. The model
produces better-structured, more concise output without it. With thinking enabled,
Claude tends to fill the budget (even at 1024 tokens) and then overproduces findings
or introduces duplicates.

**Why not thinking?** Contract review is primarily pattern matching against known legal
risk categories, not multi-step reasoning. The prompt already encodes the analysis
framework (risk areas, market benchmarks, severity criteria). Thinking adds latency
without improving the pattern matching.

**Revisit when:**
- A future model shows clear quality gains from thinking on structured legal analysis.
- We add multi-step features (e.g., cross-reference checking, obligation extraction
  with dependency graphs) where reasoning chains genuinely help.

---

## 3. Effort Level

**Choice:** `"low"` for review.

**Why:** A/B tested alongside thinking config (see table above). Low effort + no thinking
produced the best quality/speed ratio. Medium effort added ~100s of latency with no
measurable quality improvement on an 8-page MSA.

**What effort controls:** How aggressively Claude reasons before generating output.
- `"low"`: Skip deep reasoning, rely on pattern matching and prompt instructions.
- `"medium"`: Think on moderately complex tasks.
- `"high"`: Think deeply on everything (expensive, slow).

For contract review, the analysis framework is fully specified in the prompt. Claude
doesn't need to "figure out" what to look for — it needs to execute the framework
efficiently. Low effort is the right match.

**Revisit when:** We support contracts >30 pages, or contract types with complex
cross-referencing (e.g., M&A with schedules and exhibits).

---

## 4. Structured Output

**Choice:** Enabled (grammar-constrained JSON via `output_config.format`).

**Tested on:** 2026-03-11, same 8-page MSA.

| Path | Pipeline (s) | Notes |
|------|-------------|-------|
| Structured output ON | 198 | Grammar-constrained, guaranteed valid JSON |
| Structured output OFF (retry path) | 545 | Multiple retries on JSON parse/Zod failures |

**Key finding:** Structured output is ~2.8x faster than the retry path, not slower.
The grammar constraint adds marginal per-token overhead but eliminates retry loops
entirely. The retry path had to call Claude 2-3 times to get valid JSON.

**Implementation note:** Anthropic's structured output API rejects `oneOf` and `anyOf`
in JSON Schema. Our Zod schema uses a flat structure (no discriminated unions, no
`.nullable()`) with a transform layer that converts flat output to the strict internal
type. See `apps/web/lib/ai/schemas.ts` — `flatContractReviewResultSchema` +
`transformReviewResult()`.

**Revisit when:** Anthropic adds `oneOf`/`anyOf` support (then we can use the strict
Zod schema directly and remove the transform layer).

---

## 5. Max Tokens

**Choice:** `16384` for review.

**Why:** Output-only budget (thinking has its own pool, or is disabled). A full review
with ~15 findings, each with rationale + suggested language + market standard, runs
~7-8k tokens. 16k gives 2x headroom for complex contracts with many findings.

**History:**
- v1: 128k (shared ceiling for thinking + output) — caused 10-minute hangs.
- v2: 16384 (output-only after switching to manual thinking) — current.

**Revisit when:** We see truncation (`stop_reason: "max_tokens"`) in production logs.

---

## 6. Thinking Budget (when enabled)

**Choice:** Currently disabled. When it was enabled, 5000 tokens was the sweet spot.

**Research findings (from Anthropic docs):**
1. Start at minimum (1,024) and increase incrementally — no formula for "right" budget.
2. Quality vs. budget is logarithmic — doubling tokens doesn't double quality.
3. Claude tends to fill the budget at lower ranges (give 10k, it uses ~10k).
4. For Sonnet 4.6 non-coding tasks, Anthropic recommends effort="low" + budget=16384,
   or effort="medium" for more depth.
5. Changing thinking params invalidates prompt cache breakpoints.

**History:**
- v1: adaptive thinking + effort=high → 10-min hangs (shared ceiling).
- v2: manual thinking, budget=10000 → 3-5 min (too much thinking).
- v3: manual thinking, budget=5000, effort=medium → 198s.
- v4: no thinking, effort=low → 94s (current).

---

## 7. Prompt Strategy

**Choice:** Baked-in legal knowledge in a fully static system prompt (~1,548 tokens).
MSA-focused with risk areas and market benchmarks inline.

**Why static?** Enables Anthropic prompt caching. The system prompt never changes
between requests — only the user message (contract content) varies. This means the
system prompt tokens are cached after the first request and subsequent requests get
~90% cheaper input token pricing.

**What's in the prompt:**
- Role definition (contract review analyst)
- MSA risk areas with market benchmarks inline (e.g., "cap amount: market 12-24 months")
- Output schema specification (flat JSON, empty-string convention)
- Severity and negotiability criteria
- 5 self-check rules (anchor verification, no hallucination, etc.)

**What was removed (still in commented block in review.ts):**
- CUAD_RISK_CATEGORIES (32% of old prompt, ~888 tokens) — overlapped with checklists.
- 9 contract-type-specific checklists — made system prompt dynamic, broke caching.
- NEGOTIABILITY_GUIDE (~296 tokens) — Claude knows high/medium/low/none.
- 3 redundant SELF_CHECK_RULES that restated the output schema.

**Revisit when:**
- We support contract types beyond MSA (add type-specific risk areas to user message, not system prompt).
- Prompt caching is wired and we can measure the actual savings.

---

## 8. Document Size Limits

**Choice:** Warn at 150k chars, hard-reject at 200k chars.

**Why 200k?** Approximate token equivalent is ~50k tokens. Combined with the system
prompt (~1,548 tokens), this stays well within Sonnet 4.6's context window while
leaving room for output generation.

**Why warn at 150k?** Analysis quality may degrade on very long documents (attention
dilution). The warning tells users to expect longer processing and potentially less
precise results.

**Revisit when:** Anthropic ships 1M context window for Sonnet (beta exists for some
models). Would eliminate the 200k limit entirely.

---

## A/B Test Harness

The analyze route supports query parameters for live testing (TODO: remove after tuning):

```
POST /api/contracts/[id]/ai/analyze?budget=1024&effort=low&nothinking=1&nocache=1&nostructured=1
```

| Param | Effect |
|-------|--------|
| `budget=N` | Override thinking budget_tokens |
| `effort=low\|medium\|high` | Override effort level |
| `nothinking=1` | Disable thinking entirely |
| `nocache=1` | Skip cache lookup (forces fresh Claude call) |
| `nostructured=1` | Skip structured output (use retry path) |

Response includes `_timing` and `_test` fields for debugging. Remove both once
performance tuning is complete.
