# TDD — AI-Powered Contract Intelligence

**Feature:** Phase 7a — Tier 1 AI Analysis (Zero-History)
**Status:** Specced, not started
**Depends on:** Phase 4 (Redlines), Phase 1 (DocxImporter)
**PRD:** `docs/features/ai/prd.md`

---

## Technical Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Runtime | `apps/web` (API routes) | Simplest architecture, no new service. Long-running calls handled via SSE streaming. |
| Trigger | On demand (user clicks) | No cost until user wants it. Expectations are set. Results cached after first run. |
| Delivery | SSE streaming | Progressive results feel fast. Claude SDK supports natively. 10-15s total feels like 2s. |
| Prompt strategy | One Claude call per feature, parallel | Focused prompts = reliable structured output. Parallel = wall time of slowest single call. |
| LLM provider | Claude API direct (Anthropic SDK) | Already on Anthropic stack. Best structured output. Fewest moving parts. |
| Result caching | Postgres `contract_ai_analyses` table | No new infra. Persistent, queryable, backs up with existing DB. |
| Schema validation | Zod from day one | Type safety across the stack. Catches prompt output changes early. |
| Doc format for Claude | Structured Markdown with inline annotations | Compact tokens, natural for LLMs, preserves spatial context for redlines/comments. |
| Cache invalidation | Content hash (SHA-256 of Tiptap JSON) | Accurate, simple, no dependency on Phase 6 snapshots. |

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│  Frontend (ContractEditor)                                      │
│                                                                 │
│  [AI Review] button → POST /api/contracts/[id]/ai/analyze       │
│       ↓                                                         │
│  EventSource (SSE) ← streams clause cards, triage, etc.         │
│       ↓                                                         │
│  AI Panel (left) renders results progressively                  │
│                                                                 │
│  [Translate] click → POST /api/contracts/[id]/ai/translate      │
│       ↓                                                         │
│  JSON response (fast, single clause, no streaming needed)       │
└─────────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────┐
│  API Routes (apps/web)                                          │
│                                                                 │
│  /api/contracts/[id]/ai/                                        │
│    analyze/route.ts    → orchestrates parallel feature calls     │
│    translate/route.ts  → single-clause plain English (sync)     │
│    obligations/route.ts → on-demand obligation extraction (SSE) │
│                                                                 │
│  Shared:                                                        │
│    lib/ai/pipeline.ts       → orchestrator                      │
│    lib/ai/extract.ts        → Tiptap JSON → structured Markdown │
│    lib/ai/prompts/*.ts      → per-feature prompt templates      │
│    lib/ai/schemas.ts        → Zod schemas for all results       │
│    lib/ai/cache.ts          → read/write contract_ai_analyses   │
│    lib/ai/hash.ts           → content hash for cache keys       │
└─────────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────┐
│  Claude API (Anthropic SDK)                                     │
│                                                                 │
│  Parallel calls per feature:                                    │
│    triageRedlines(markdown)                                     │
│    assessClauseRisk(markdown)                                   │
│    detectOneSided(markdown)                                     │
│    detectMissingClauses(markdown, contractType)                 │
│                                                                 │
│  On-demand calls:                                               │
│    extractObligations(markdown)                                 │
│    detectContradictions(markdown)                                │
│    translateClause(clauseText)                                  │
└─────────────────────────────────────────────────────────────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────────┐
│  Postgres                                                       │
│                                                                 │
│  contract_ai_analyses table                                     │
│    cached results per (contractId, docVersion, feature)         │
└─────────────────────────────────────────────────────────────────┘
```

---

## Data Model

### New Table: `contract_ai_analyses`

```sql
CREATE TABLE contract_ai_analyses (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id   UUID NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  doc_version   TEXT NOT NULL,           -- SHA-256 content hash (first 16 chars)
  feature       TEXT NOT NULL,           -- 'triage' | 'risk' | 'one_sided' | 'missing' | 'obligations' | 'contradictions' | 'translation'
  result        JSONB NOT NULL,          -- Zod-validated per-feature result
  model         TEXT NOT NULL,           -- e.g. 'claude-sonnet-4-20250514'
  input_tokens  INTEGER NOT NULL,        -- for cost tracking
  output_tokens INTEGER NOT NULL,        -- for cost tracking
  duration_ms   INTEGER NOT NULL,        -- for performance tracking
  triggered_by  TEXT NOT NULL,           -- userId who triggered the analysis
  created_at    TIMESTAMP DEFAULT NOW(),

  CONSTRAINT uq_analysis UNIQUE (contract_id, doc_version, feature)
);

CREATE INDEX idx_ai_analyses_contract ON contract_ai_analyses (contract_id);
CREATE INDEX idx_ai_analyses_lookup ON contract_ai_analyses (contract_id, doc_version);
```

### Drizzle Schema

```ts
// packages/db/src/schema/contract-ai-analyses.ts

import { pgTable, uuid, text, jsonb, integer, timestamp, unique, index } from 'drizzle-orm/pg-core'
import { contracts } from './contracts'

export const aiFeatureType = [
  'triage',
  'risk',
  'one_sided',
  'missing',
  'obligations',
  'contradictions',
  'translation',
] as const
export type AiFeatureType = (typeof aiFeatureType)[number]

export const contractAiAnalyses = pgTable(
  'contract_ai_analyses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    contractId: uuid('contract_id')
      .notNull()
      .references(() => contracts.id, { onDelete: 'cascade' }),
    docVersion: text('doc_version').notNull(),
    feature: text('feature').$type<AiFeatureType>().notNull(),
    result: jsonb('result').notNull(),
    model: text('model').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    durationMs: integer('duration_ms').notNull(),
    triggeredBy: text('triggered_by').notNull(),
    createdAt: timestamp('created_at').defaultNow(),
  },
  (t) => [
    unique('uq_analysis').on(t.contractId, t.docVersion, t.feature),
    index('idx_ai_analyses_contract').on(t.contractId),
    index('idx_ai_analyses_lookup').on(t.contractId, t.docVersion),
  ],
)
```

### Relations

```ts
// Add to existing relations file
export const contractAiAnalysesRelations = relations(contractAiAnalyses, ({ one }) => ({
  contract: one(contracts, {
    fields: [contractAiAnalyses.contractId],
    references: [contracts.id],
  }),
}))
```

---

## Zod Result Schemas

Each AI feature has a strictly typed result schema. These are validated before writing to DB and after reading from DB.

```ts
// apps/web/lib/ai/schemas.ts

import { z } from 'zod'

// ─── Shared ───

const clauseRefSchema = z.object({
  section: z.string(),           // e.g. "8.2"
  title: z.string(),             // e.g. "Indemnification"
  startText: z.string(),         // first ~50 chars for anchoring to doc
})

// ─── F1: Triage ───

const triageItemSchema = z.object({
  changeId: z.string(),          // maps to redline markId
  changeType: z.enum(['insert', 'delete']),
  clauseRef: clauseRefSchema,
  summary: z.string(),           // one-line: what the change does
  rationale: z.string(),         // why it's in this category
})

export const triageResultSchema = z.object({
  needsReview: z.array(triageItemSchema),
  standard: z.array(triageItemSchema),
  cosmetic: z.array(triageItemSchema),
})
export type TriageResult = z.infer<typeof triageResultSchema>

// ─── F2: Clause Risk Breakdown ───

const riskClauseSchema = z.object({
  clauseRef: clauseRefSchema,
  risk: z.enum(['high', 'medium', 'low']),
  summary: z.string(),           // plain-English: what the clause does
  rationale: z.string(),         // why this risk level
  isStandard: z.boolean(),       // true if typical for this contract type
})

export const riskResultSchema = z.object({
  contractType: z.string(),      // inferred contract type
  clauses: z.array(riskClauseSchema),
})
export type RiskResult = z.infer<typeof riskResultSchema>

// ─── F3: One-Sided Language ───

const oneSidedItemSchema = z.object({
  clauseRef: clauseRefSchema,
  favouredParty: z.enum(['you', 'counterparty']),
  asymmetry: z.string(),         // "Indemnity is unilateral — only you indemnify them"
  suggestedMutual: z.string().nullable(), // suggested mutual alternative, if applicable
})

export const oneSidedResultSchema = z.object({
  items: z.array(oneSidedItemSchema),
})
export type OneSidedResult = z.infer<typeof oneSidedResultSchema>

// ─── F4: Missing Clause Detection ───

const missingClauseSchema = z.object({
  clauseType: z.string(),        // e.g. "Limitation of Liability"
  importance: z.enum(['critical', 'recommended', 'optional']),
  description: z.string(),       // what this clause typically covers
  risk: z.string(),              // what could go wrong without it
})

export const missingResultSchema = z.object({
  contractType: z.string(),
  missingClauses: z.array(missingClauseSchema),
})
export type MissingResult = z.infer<typeof missingResultSchema>

// ─── F5: Plain English Translation ───

export const translationResultSchema = z.object({
  originalText: z.string(),
  plainEnglish: z.string(),
  keyImplication: z.string(),    // "This means if they breach, the most you can recover is..."
})
export type TranslationResult = z.infer<typeof translationResultSchema>

// ─── F6: Obligation Extraction ───

const obligationSchema = z.object({
  clauseRef: clauseRefSchema,
  obligationType: z.enum([
    'payment',
    'compliance',
    'reporting',
    'deliverable',
    'notice',
    'termination',
    'other',
  ]),
  description: z.string(),
  party: z.enum(['you', 'counterparty', 'mutual']),
  deadline: z.string().nullable(),     // "Within 30 days of request" or null
  consequence: z.string().nullable(),  // "Material breach" or null
  isRecurring: z.boolean(),
})

export const obligationsResultSchema = z.object({
  obligations: z.array(obligationSchema),
})
export type ObligationsResult = z.infer<typeof obligationsResultSchema>

// ─── F7: Contradiction Detection ───

const contradictionSchema = z.object({
  clauseA: clauseRefSchema,
  clauseB: clauseRefSchema,
  description: z.string(),       // "Section 4.2 says X but Section 9.1 says Y"
  severity: z.enum(['material', 'minor']),
})

export const contradictionsResultSchema = z.object({
  contradictions: z.array(contradictionSchema),
})
export type ContradictionsResult = z.infer<typeof contradictionsResultSchema>

// ─── Schema Registry ───

export const aiResultSchemas = {
  triage: triageResultSchema,
  risk: riskResultSchema,
  one_sided: oneSidedResultSchema,
  missing: missingResultSchema,
  translation: translationResultSchema,
  obligations: obligationsResultSchema,
  contradictions: contradictionsResultSchema,
} as const
```

---

## Document Content Extraction

### Tiptap JSON → Structured Markdown

The extractor converts Tiptap's JSON document tree into Markdown enriched with inline annotations for redlines and comments.

```ts
// apps/web/lib/ai/extract.ts

interface ExtractionContext {
  redlines: RedlineRow[]         // from DB: all redlines for this contract
  comments: CommentRow[]         // from DB: all comments (internal only, filtered by party)
  callerParty: 'internal' | 'counterparty'
}

interface ExtractionResult {
  markdown: string               // the full structured Markdown
  contentHash: string            // SHA-256 hash for cache key
  metadata: {
    contractType: string | null  // from contracts.contractType
    wordCount: number
    clauseCount: number
    redlineCount: number
    commentCount: number
  }
}

function extractForAi(
  tiptapJson: JSONContent,
  context: ExtractionContext,
): ExtractionResult
```

### Markdown Format

The extractor produces Markdown that looks like this:

```markdown
---
Contract Type: MSA
Parties: Pact Inc (you) ↔ Acme Corp (counterparty)
Total Redlines: 14 (9 pending, 3 accepted, 2 rejected)
---

## 1. Definitions

"Confidential Information" means any information disclosed by either party...

## 8. Indemnification

8.1 Each party shall indemnify [DELETED by Acme Corp (counterparty) | pending]"and hold harmless"[/DELETED] the other party against all claims [INSERTED by Acme Corp (counterparty) | pending]"arising directly from"[/INSERTED] negligent acts...

[COMMENT by Jane (your team) | internal | unresolved]
"This narrows our protection significantly — push back"
[/COMMENT]

8.2 The indemnifying party's aggregate liability shall not exceed [DELETED by Acme Corp (counterparty) | pending]"two times the annual fees paid"[/DELETED] [INSERTED by Acme Corp (counterparty) | pending]"the fees paid in the preceding 12 months"[/INSERTED].

## 9. Limitation of Liability

9.1 Neither party shall be liable for any indirect, incidental...
[No redlines or comments on this section]

## 15. Termination

15.1 Either party may terminate [INSERTED by Acme Corp (counterparty) | pending]"for convenience upon 30 days written notice"[/INSERTED]...
```

### Key Design Decisions for the Extractor

1. **Redline annotations are inline** — placed exactly where they appear in the document so Claude sees the spatial context. Not in a separate table.

2. **Comments are placed after their anchored text** — as close to the anchor position as possible. Includes author, party, visibility, and resolution status.

3. **Accepted/rejected redlines are included but marked** — Claude needs to know what's already been resolved vs. what's pending. Format: `[INSERTED by ... | accepted]`.

4. **Internal comments only** — the extraction respects party visibility. When analyzing for an internal user, include internal comments. Never include the counterparty's internal comments.

5. **Metadata header** — contract type, parties, redline summary counts. Gives Claude immediate context before reading the document.

6. **Section numbers preserved** — critical for clause references in AI output. The `clauseRef.section` field in results maps back to these.

### Content Hashing

```ts
// apps/web/lib/ai/hash.ts

import { createHash } from 'crypto'
import type { JSONContent } from '@tiptap/core'

/**
 * Generate a deterministic content hash for cache invalidation.
 * Includes document content + redline states (since accepting a redline
 * should invalidate the triage cache even if the text hasn't changed yet).
 */
export function computeDocVersion(
  tiptapJson: JSONContent,
  redlineStates: Array<{ id: string; status: string }>,
): string {
  const payload = JSON.stringify({ doc: tiptapJson, redlines: redlineStates })
  return createHash('sha256').update(payload).digest('hex').slice(0, 16)
}
```

Note: the hash includes redline statuses because accepting/rejecting a redline changes the analysis context (triage categories shift) even if the document text hasn't been edited yet.

---

## AI Pipeline

### Orchestrator

```ts
// apps/web/lib/ai/pipeline.ts

import Anthropic from '@anthropic-ai/sdk'

const anthropic = new Anthropic()

interface AnalysisRequest {
  contractId: string
  docVersion: string
  markdown: string
  metadata: ExtractionResult['metadata']
  features: AiFeatureType[]      // which features to run
  triggeredBy: string            // userId
}

interface FeatureResult {
  feature: AiFeatureType
  result: unknown                // validated by Zod before storage
  model: string
  inputTokens: number
  outputTokens: number
  durationMs: number
}

/**
 * Run requested features in parallel. Each feature is an independent
 * Claude API call with its own focused prompt.
 *
 * Returns an async generator that yields results as they complete
 * (for SSE streaming to the frontend).
 */
async function* analyzeContract(
  request: AnalysisRequest,
): AsyncGenerator<FeatureResult> {
  const promises = request.features.map((feature) =>
    runFeature(feature, request).then((result) => ({ feature, result })),
  )

  // Yield results as each parallel call completes (fastest first)
  for (const promise of raceAll(promises)) {
    const { feature, result } = await promise
    yield result
  }
}
```

### Per-Feature Runner

```ts
// apps/web/lib/ai/pipeline.ts (continued)

async function runFeature(
  feature: AiFeatureType,
  request: AnalysisRequest,
): Promise<FeatureResult> {
  const prompt = getPrompt(feature, request.markdown, request.metadata)
  const schema = aiResultSchemas[feature]

  const startTime = Date.now()

  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',  // configurable per feature
    max_tokens: 4096,
    system: prompt.system,
    messages: [{ role: 'user', content: prompt.user }],
  })

  const durationMs = Date.now() - startTime
  const text = response.content[0].type === 'text' ? response.content[0].text : ''

  // Parse JSON from Claude's response
  const json = JSON.parse(text)

  // Validate against Zod schema — throws if shape doesn't match
  const validated = schema.parse(json)

  return {
    feature,
    result: validated,
    model: response.model,
    inputTokens: response.usage.input_tokens,
    outputTokens: response.usage.output_tokens,
    durationMs,
  }
}
```

### Prompt Templates

Each feature has its own prompt file. Prompts follow a consistent structure:

```ts
// apps/web/lib/ai/prompts/triage.ts

import type { ExtractionResult } from '../extract'

export function triagePrompt(markdown: string, metadata: ExtractionResult['metadata']) {
  return {
    system: `You are a contract analysis assistant. Your task is to triage redline changes in a contract.

Classify each tracked change (INSERTED or DELETED) into exactly one category:

1. "needsReview" — Substantive changes that alter rights, obligations, liability, or risk. Changes that a lawyer MUST review before accepting.

2. "standard" — Common negotiation positions that are within normal range. Typical modifications that most lawyers would accept or address routinely.

3. "cosmetic" — Formatting changes, defined term capitalisation, section renumbering, punctuation, or changes with no legal significance.

RULES:
- Every tracked change must be classified into exactly one category
- When in doubt, escalate to "needsReview" — false positives are better than false negatives
- Each item needs a one-line summary (what the change does) and rationale (why this category)
- Reference the change by its changeId (the mark ID in brackets)

Respond with valid JSON matching this exact structure:
{
  "needsReview": [{ "changeId": "...", "changeType": "insert|delete", "clauseRef": { "section": "...", "title": "...", "startText": "..." }, "summary": "...", "rationale": "..." }],
  "standard": [...],
  "cosmetic": [...]
}`,

    user: `Analyze this contract and triage all tracked changes:

${markdown}`,
  }
}
```

Similar prompt files for each feature:
- `apps/web/lib/ai/prompts/triage.ts`
- `apps/web/lib/ai/prompts/risk.ts`
- `apps/web/lib/ai/prompts/one-sided.ts`
- `apps/web/lib/ai/prompts/missing.ts`
- `apps/web/lib/ai/prompts/obligations.ts`
- `apps/web/lib/ai/prompts/contradictions.ts`
- `apps/web/lib/ai/prompts/translate.ts`

---

## API Routes

### POST `/api/contracts/[id]/ai/analyze`

The primary analysis endpoint. Streams results via SSE.

```ts
// apps/web/app/api/contracts/[id]/ai/analyze/route.ts

export async function POST(req: Request, { params }: { params: { id: string } }) {
  // 1. Auth + access check
  const access = await resolveContractAccess(params.id)
  if (!access) return new Response('Unauthorized', { status: 401 })

  // 2. Parse request body
  const { features } = await req.json()
  // features: AiFeatureType[] — which features to run
  // Default: ['triage', 'risk', 'one_sided', 'missing'] (the core bundle)

  // 3. Get document content
  const doc = await getContractDocument(params.id)
  const tiptapJson = yDocToTiptapJson(doc.ydoc)

  // 4. Get redlines + comments for annotation context
  const redlines = await getRedlines(params.id)
  const comments = await getComments(params.id, access.party)

  // 5. Extract structured Markdown
  const extraction = extractForAi(tiptapJson, { redlines, comments, callerParty: access.party })

  // 6. Check cache — return cached results for any features that haven't changed
  const docVersion = computeDocVersion(tiptapJson, redlines.map(r => ({ id: r.id, status: r.status })))
  const cached = await getCachedAnalyses(params.id, docVersion, features)

  const uncachedFeatures = features.filter(f => !cached.has(f))

  // 7. Stream response
  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()

      const send = (event: string, data: unknown) => {
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
      }

      // Send cached results immediately
      for (const [feature, result] of cached) {
        send('feature_result', { feature, result, cached: true })
      }

      // Run uncached features in parallel, stream as they complete
      if (uncachedFeatures.length > 0) {
        const generator = analyzeContract({
          contractId: params.id,
          docVersion,
          markdown: extraction.markdown,
          metadata: extraction.metadata,
          features: uncachedFeatures,
          triggeredBy: access.session.user.id,
        })

        for await (const featureResult of generator) {
          // Cache the result
          await cacheAnalysis(params.id, docVersion, featureResult)

          // Stream to client
          send('feature_result', {
            feature: featureResult.feature,
            result: featureResult.result,
            cached: false,
          })
        }
      }

      send('done', { analysisId: docVersion })
      controller.close()
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  })
}
```

### POST `/api/contracts/[id]/ai/translate`

Synchronous, single-clause translation. No streaming needed — fast enough for inline display.

```ts
// apps/web/app/api/contracts/[id]/ai/translate/route.ts

export async function POST(req: Request, { params }: { params: { id: string } }) {
  const access = await resolveContractAccess(params.id)
  if (!access) return new Response('Unauthorized', { status: 401 })

  const { clauseText } = await req.json()

  // Translation is per-clause, not per-document — cache key includes clause text
  const cacheKey = createHash('sha256').update(clauseText).digest('hex').slice(0, 16)
  const cached = await getCachedAnalysis(params.id, cacheKey, 'translation')
  if (cached) return Response.json(cached.result)

  const result = await runFeature('translation', {
    contractId: params.id,
    docVersion: cacheKey,
    markdown: clauseText,
    metadata: { contractType: null, wordCount: 0, clauseCount: 1, redlineCount: 0, commentCount: 0 },
    features: ['translation'],
    triggeredBy: access.session.user.id,
  })

  await cacheAnalysis(params.id, cacheKey, result)

  return Response.json(result.result)
}
```

### POST `/api/contracts/[id]/ai/obligations`

On-demand obligation extraction with SSE streaming.

```ts
// apps/web/app/api/contracts/[id]/ai/obligations/route.ts

// Same pattern as /analyze but only runs the 'obligations' feature.
// Separate route because obligations are requested independently
// (not part of the default analysis bundle) and have their own
// UI surface (obligation table view).
```

---

## Frontend Integration

### AI Panel Component

```ts
// apps/web/components/editor/AiPanel.tsx

interface AiPanelProps {
  contractId: string
  isOpen: boolean
  onClose: () => void
}

// States:
// - idle: panel closed, no analysis running
// - loading: analysis requested, waiting for first SSE event
// - streaming: receiving results progressively
// - complete: all features done, showing full results
// - error: analysis failed

// The panel renders:
// 1. Triage summary bar (if triage results available)
// 2. Clause cards (from risk + one_sided results)
// 3. Missing clause alerts (from missing results)
// 4. Expandable detail for each card
```

### SSE Client Hook

```ts
// apps/web/hooks/useAiAnalysis.ts

interface UseAiAnalysisReturn {
  analyze: (features?: AiFeatureType[]) => void
  results: Partial<Record<AiFeatureType, unknown>>
  status: 'idle' | 'loading' | 'streaming' | 'complete' | 'error'
  error: string | null
}

function useAiAnalysis(contractId: string): UseAiAnalysisReturn {
  // Uses EventSource to connect to /api/contracts/[id]/ai/analyze
  // Accumulates results as SSE events arrive
  // Updates state progressively so UI renders incrementally
}
```

### Inline Signal Marks

AI signals in the document margin are rendered as decorations (not Tiptap marks — they're ephemeral, not part of the document state).

```ts
// apps/web/extensions/AiSignalDecoration.ts

// ProseMirror DecorationSet created from AI analysis results.
// Each decoration is a widget positioned at the start of the relevant clause.
// Renders a colored dot (red/amber/green) in the left margin.
// Click opens the AI panel scrolled to the relevant clause card.
```

### Translation Tooltip

```ts
// apps/web/components/editor/TranslateTooltip.tsx

// Appears on text selection + click "Translate" from FloatingContextBar.
// Calls POST /api/contracts/[id]/ai/translate with selected text.
// Renders inline tooltip with plain English translation.
// Cached per clause text (no re-request for same selection).
```

---

## Caching Strategy

### Cache Reads

On every analysis request:

1. Compute `docVersion` from current Tiptap JSON + redline statuses
2. Query `contract_ai_analyses` for matching `(contractId, docVersion, feature)` rows
3. For any cache hits, stream results immediately (marked `cached: true`)
4. For any cache misses, run Claude API calls

### Cache Writes

After each feature call completes:

1. Validate result against Zod schema
2. Upsert into `contract_ai_analyses` (the unique constraint handles conflicts)
3. Stream result to client

### Cache Invalidation

Implicit via content hash — no explicit invalidation needed. When the document or redline statuses change, the hash changes, and the next analysis will be a cache miss. Old rows remain in the table (useful for historical analytics) but are never served.

### Cache Cleanup (optional, future)

A periodic job could prune old analysis rows where `doc_version` no longer matches the current document. Not needed for v1 — the table grows slowly (one row per feature per document version).

---

## Error Handling

### Claude API Failures

```ts
try {
  const result = await runFeature(feature, request)
  yield result
} catch (error) {
  if (error instanceof Anthropic.RateLimitError) {
    // Retry with exponential backoff (max 3 attempts)
    yield* retryFeature(feature, request, { maxRetries: 3 })
  } else if (error instanceof Anthropic.APIError) {
    // Stream error event to client — UI shows "Analysis unavailable"
    yield { feature, error: 'API error', code: error.status }
  } else {
    // Unknown error — log and stream error event
    logger.error('AI analysis failed', { feature, error })
    yield { feature, error: 'Analysis failed' }
  }
}
```

### Zod Validation Failures

If Claude returns JSON that doesn't match the expected schema:

1. Log the raw response for debugging
2. Retry once with an appended message: "Your response did not match the required JSON schema. Please try again."
3. If retry also fails, stream an error event for that specific feature. Other features continue unaffected.

### Partial Results

Since features run independently, a failure in one doesn't block others. The frontend renders whatever succeeded and shows an error state for the failed feature.

---

## Rate Limiting & Cost Controls

### Per-Org Rate Limits

```ts
// Enforced at the API route level

const AI_RATE_LIMITS = {
  analysesPerHour: 20,          // full analysis runs per org per hour
  translationsPerHour: 100,     // individual translations per org per hour
}
```

Rate limits are checked against a simple counter in the DB (or in-memory if Redis is added later). If exceeded, return `429 Too Many Requests` with a `Retry-After` header.

### Token Usage Tracking

Every analysis records `input_tokens` and `output_tokens` in the `contract_ai_analyses` table. This enables:

- Per-org usage dashboards (future)
- Cost allocation per contract
- Anomaly detection (unexpectedly large documents eating tokens)

### Model Selection

Different features can use different models based on complexity vs. cost:

| Feature | Recommended Model | Rationale |
|---|---|---|
| Triage | claude-sonnet | Classification task, doesn't need Opus |
| Risk breakdown | claude-sonnet | Structured analysis, Sonnet is sufficient |
| One-sided detection | claude-sonnet | Pattern matching, well-scoped |
| Missing clauses | claude-sonnet | Checklist comparison |
| Plain English translation | claude-haiku | Simple transformation, needs to be fast |
| Obligation extraction | claude-sonnet | Structured extraction, moderate complexity |
| Contradiction detection | claude-sonnet | Cross-reference reasoning |

Model selection is configurable per feature in a config object, not hardcoded in prompts.

---

## Security Considerations

### Access Control

- All AI routes use `resolveContractAccess()` — same auth pattern as all other contract endpoints
- AI results respect party visibility: internal comments are only included in analysis for internal users
- AI analysis results are not party-scoped in the DB (same analysis serves both parties) UNLESS internal comments are included — in that case, results must be cached separately per party

### Data Boundaries

- Contract content is sent to Claude API. Anthropic's data retention policy applies (no training on API data by default).
- No cross-org data is ever included in a prompt. Each analysis is strictly scoped to a single contract.
- AI results are stored in the org's own DB rows. No shared state between orgs.

### Input Validation

- Maximum document size enforced before sending to Claude (e.g., 200,000 characters / ~50,000 tokens). Documents exceeding this get a clear error: "Document is too large for AI analysis."
- Feature list in request body validated against the enum. No arbitrary strings reach the prompt layer.

---

## File Structure

```
apps/web/
  lib/ai/
    pipeline.ts              # orchestrator: analyzeContract(), runFeature()
    extract.ts               # Tiptap JSON → structured Markdown
    hash.ts                  # computeDocVersion()
    cache.ts                 # read/write contract_ai_analyses
    schemas.ts               # Zod schemas for all feature results
    config.ts                # model selection, rate limits, feature flags
    prompts/
      triage.ts
      risk.ts
      one-sided.ts
      missing.ts
      obligations.ts
      contradictions.ts
      translate.ts
  app/api/contracts/[id]/ai/
    analyze/route.ts         # SSE streaming, core analysis bundle
    translate/route.ts       # sync, single-clause translation
    obligations/route.ts     # SSE streaming, on-demand
  components/editor/
    AiPanel.tsx              # left panel: triage, clause cards, analysis
    AiTriageBar.tsx          # summary bar: "3 need review · 9 standard · 12 cosmetic"
    AiClauseCard.tsx         # individual clause card in AI panel
    AiObligationTable.tsx    # structured obligation view
    TranslateTooltip.tsx     # inline plain English tooltip
  extensions/
    AiSignalDecoration.ts    # ProseMirror decorations for margin dots
  hooks/
    useAiAnalysis.ts         # SSE client hook
    useTranslate.ts          # translation hook

packages/db/src/schema/
  contract-ai-analyses.ts    # new table
```

---

## Testing Strategy

### Unit Tests

| What | How |
|---|---|
| Zod schemas | Test that valid results parse, invalid results throw |
| Content hash | Test determinism: same input = same hash, different input = different hash |
| Markdown extractor | Test against known Tiptap JSON snapshots with redlines + comments |
| Prompt templates | Snapshot tests: prompts render correctly for given inputs |
| Cache read/write | Test upsert behavior, cache hits, cache misses |

### Integration Tests

| What | How |
|---|---|
| `/api/contracts/[id]/ai/analyze` | Mock Claude API, verify SSE events stream correctly |
| `/api/contracts/[id]/ai/translate` | Mock Claude API, verify sync JSON response |
| Access control | Verify unauthorized users get 401, party visibility is respected |
| Rate limiting | Verify 429 after exceeding limit |
| Cache behavior | First request calls Claude, second request returns cached |

### Manual / QA Tests

| What | How |
|---|---|
| Real contract analysis | Upload actual redlined contracts, verify triage accuracy |
| Long documents | Test with 30+ page contracts for latency and token limits |
| Streaming UX | Verify progressive rendering in the AI panel |
| Error states | Kill Claude API mid-stream, verify graceful degradation |

---

## Migration Plan

### Database Migration

Single migration file:

```ts
// packages/db/migrations/XXXX_add_contract_ai_analyses.ts

export async function up(db) {
  await db.schema.createTable('contract_ai_analyses')
    // ... as defined in Data Model section
}

export async function down(db) {
  await db.schema.dropTable('contract_ai_analyses')
}
```

### Feature Flag

AI features are gated behind an org-level feature flag:

```sql
UPDATE organization SET features = features || '{"ai_analysis": true}'::jsonb WHERE id = '...';
```

All AI API routes check this flag before proceeding. Frontend hides the AI Review button when the flag is off.

### Rollout Stages

1. **Internal dogfood** — enable for our own org, test with real contracts
2. **Private beta** — enable for 5-10 orgs, gather feedback on triage accuracy
3. **GA** — enable for all orgs (or all paid plans)

---

## Open Technical Questions

1. **Yjs → Tiptap JSON conversion:** The document is stored as Yjs binary (`ydoc` column). We need to convert to Tiptap JSON for the extractor. Verify that the existing `yDocToTiptapJson` utility handles all node types correctly.

2. **Mark ID mapping:** Triage results reference `changeId` which maps to redline `markId`. Need to verify that mark IDs in the Tiptap JSON match the `markId` values in the `redlines` table reliably.

3. **Concurrent analysis requests:** If two users trigger analysis on the same document at the same time, both will get cache misses and call Claude. The unique constraint handles the DB write (one wins, one gets a conflict). Should we add a lock or just accept the occasional duplicate call?

4. **SSE connection lifecycle:** What happens if the user navigates away mid-analysis? The SSE connection drops, but the Claude API calls are already in flight. Should we let them complete and cache the results (wasted if never read) or abort them?

5. **Document size limits:** What's the right max document size for AI analysis? Need to measure token counts for representative contracts (10-page NDA vs. 50-page MSA) and set limits accordingly.
