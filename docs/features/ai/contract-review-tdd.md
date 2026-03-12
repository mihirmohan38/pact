# TDD — AI Contract Review (Plain Document Analysis)

**Feature:** Contract Review — risk analysis, one-sided detection, missing clauses, suggested redlines
**Status:** Designed, not started
**PRD:** `docs/features/ai/contract-review-prd.md`
**Depends on:** Phase 7a AI pipeline (triage — built, uncommitted)

---

## Technical Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Prompt architecture | Single combined prompt | Legal skill proves one-pass works. Anthropic docs: "Claude handles multi-step reasoning internally." Cross-referencing is natural. 4x cheaper than parallel. |
| Thinking mode | Adaptive thinking, effort=high | Better analysis quality with built-in self-correction. ~$0.05 cost increase per analysis. |
| Model | claude-sonnet-4-6 | Best quality-to-cost ratio for analysis tasks. Opus for future complex features. |
| Document anchoring | ¶ paragraph markers in extraction | Deterministic mapping, ~99% reliable, negligible token cost. Eliminates fuzzy matching. |
| Panel integration | Tab in existing annotations panel | Zero layout disruption. Promotes to clause focus mode in v1.1. |
| Authorship model | User-attributed redlines | AI origin tracked internally, not visible to counterparty. User owns the edit. |
| Feature flag | None (always on) | Discoverable by all users. Pricing gate added later if needed. |
| Caching | Same `contract_ai_analyses` table | New feature type `"review"`. Same cache key pattern: `(contractId, docVersion, "review", party)`. |

---

## Architecture

```
User clicks "AI Review"
    │
    ▼
Frontend: useAiAnalysis.analyzeReview()
    │
    ▼
POST /api/contracts/[id]/ai/analyze  { features: ["review"] }
    │
    ▼
Route handler:
  1. resolveContractAccess() — auth + party
  2. Fetch Yjs binary → Tiptap JSON
  3. Fetch redlines + comments (with party visibility filter)
  4. extractForAiWithAnchors(tiptapJson, context)
     → structured Markdown with ¶ markers
     → anchorMap: Map<string, TiptapNodePosition>
  5. computeDocVersion(tiptapJson, redlineStates) → cache key
  6. getCachedAnalyses("review") → cache hit?
  7. If miss: buildReviewPrompt(markdown, metadata)
     → Claude API (adaptive thinking, effort=high)
     → JSON extract → Zod validation → ContractReviewResult
  8. cacheAnalysis("review", result)
  9. Return { docVersion, result, anchorMap }
    │
    ▼
Frontend receives result:
  → Render summary bar (risk level, counts, executive summary)
  → Render finding cards (grouped by severity)
  → Store anchorMap for Apply + bidirectional navigation
```

---

## Data Model

### New Feature Type

Add `"review"` to the existing `AI_FEATURE_TYPES` enum in `packages/db/src/schema/contract-ai-analyses.ts`:

```typescript
export const AI_FEATURE_TYPES = [
  "triage",
  "risk",
  "one_sided",
  "missing",
  "translation",
  "obligations",
  "contradictions",
  "review",        // NEW: combined contract review
] as const;
```

The `contract_ai_analyses` table is unchanged — `review` results are stored as a single JSONB blob in the `result` column, validated by `contractReviewResultSchema`.

### Anchor Position Map

The anchor map is **not stored in the database**. It's computed during extraction and returned in the API response. It's ephemeral — if the document changes, the anchors are recomputed.

```typescript
// Returned alongside the analysis result
interface AnchorMap {
  [anchorId: string]: {
    /** Index path in the Tiptap JSON tree, e.g. [0, 3, 2] for page→block→child */
    path: number[];
    /** The node type (paragraph, heading, listItem, etc.) */
    nodeType: string;
    /** Character offset of the node's text start in the flat document */
    textOffset: number;
  };
}
```

---

## Zod Schema

Add to `apps/web/lib/ai/schemas.ts`:

```typescript
// ─── Contract Review ────────────────────────────────────────────────────────────

const reviewFindingSchema = z.object({
  /** Paragraph anchor from the extraction (e.g., "¶13") */
  anchorId: z.string(),
  severity: z.enum(["critical", "notable", "informational"]),
  category: z.enum(["risk", "one_sided", "missing", "vague", "consistency"]),
  /** One-line description of the issue */
  finding: z.string(),
  /** Why this matters — concrete impact */
  rationale: z.string(),
  /** What's normal for this contract type. null if not applicable. */
  marketStandard: z.string().nullable(),
  negotiability: z.enum(["high", "medium", "low", "none"]),
  /** Exact text from the document to be replaced. null for missing clauses. */
  currentLanguage: z.string().nullable(),
  /** Suggested replacement text. null for "delete this" recommendations. */
  suggestedLanguage: z.string().nullable(),
  /** Compromise position if primary suggestion is rejected. null if none. */
  fallbackLanguage: z.string().nullable(),
  /** For missing clause findings: which ¶ anchor to insert after */
  insertAfter: z.string().nullable(),
});
export type ReviewFinding = z.infer<typeof reviewFindingSchema>;

const reviewAcceptableSchema = z.object({
  anchorId: z.string(),
  /** Clause name / title */
  clause: z.string(),
  /** One-line summary of why it's acceptable */
  summary: z.string(),
});

const preSigningAlertSchema = z.object({
  anchorId: z.string().nullable(),
  alertType: z.enum(["blank_field", "missing_exhibit", "executed", "consistency"]),
  description: z.string(),
});

export const contractReviewResultSchema = z.object({
  /** AI-inferred contract type */
  contractType: z.string(),
  /** Overall risk assessment */
  overallRisk: z.enum(["high", "medium", "low"]),
  /** 2-3 sentence executive summary */
  executiveSummary: z.string(),
  /** Pre-signing alerts (blank fields, missing exhibits, etc.) */
  preSigningAlerts: z.array(preSigningAlertSchema),
  /** Flagged findings sorted by severity (critical first) */
  findings: z.array(reviewFindingSchema),
  /** Clauses reviewed and found acceptable */
  acceptable: z.array(reviewAcceptableSchema),
});
export type ContractReviewResult = z.infer<typeof contractReviewResultSchema>;
```

Add to the registry:

```typescript
export const aiResultSchemas = {
  // ... existing
  review: contractReviewResultSchema,
} as const;
```

---

## Extraction Changes

### Paragraph Anchors

Modify `extractForAi()` in `apps/web/lib/ai/extract.ts` to:

1. Assign sequential `¶N` IDs to each block-level node
2. Emit `[¶N] ` prefix at the start of each paragraph/heading line
3. Build and return an `anchorMap` alongside the markdown

```typescript
// New return type
export interface ExtractionResult {
  markdown: string;
  metadata: { /* unchanged */ };
  /** Maps ¶ anchor IDs to Tiptap node positions. Only populated when anchors are enabled. */
  anchorMap: AnchorMap;
}

// In extractBlock(), before each paragraph/heading:
const anchorId = `¶${nextAnchorIndex++}`;
anchorMap[anchorId] = { path: currentPath, nodeType: node.type, textOffset };
lines.push(`[${anchorId}] ${headingOrParagraphText}`);
```

**Implementation detail:** The anchor counter is a simple incrementing integer. It resets per extraction. The ¶ prefix is included in the markdown the AI sees but stripped when computing word count (same as existing redline annotation stripping).

**Backward compatibility:** The existing `extractForAi()` signature changes — add an optional `{ includeAnchors?: boolean }` parameter. Default `false` for triage (which doesn't need anchors), `true` for review.

### Plain Document Extraction

When there are no redlines or comments, `extractForAi()` already handles this correctly — the markdown is just clean text with section numbers. No changes needed beyond adding ¶ markers.

---

## Prompt Template

### File: `apps/web/lib/ai/prompts/review.ts`

```typescript
interface ReviewPromptInput {
  markdown: string;  // ¶-anchored contract markdown
  metadata: {
    contractType: string | null;
    wordCount: number;
    clauseCount: number;
    redlineCount: number;
    commentCount: number;
  };
  callerParty: "internal" | "counterparty";
  partyNames?: {
    internal: string;
    counterparty: string;
  };
}

export function buildReviewPrompt(input: ReviewPromptInput): {
  system: string;
  user: string;
}
```

### System Prompt Structure

```
1. Role definition
   "You are a contract review specialist. Your task is to analyze a contract
    and produce structured findings..."

2. Risk categories (from CUAD 41 + extensions)
   <risk_categories>
   [Full taxonomy from legal skill: liability, indemnification, IP, termination, etc.]
   </risk_categories>

3. Contract-type checklist (conditional)
   <checklist type="saas">
   [SaaS-specific checklist from legal skill — only if detected type is SaaS]
   </checklist>

4. Market standard benchmarks
   <benchmarks>
   [Threshold table from legal skill: liability cap, non-compete, SLA, etc.]
   </benchmarks>

5. Negotiability guide
   <negotiability_guide>
   [High/Medium/Low/None definitions + power dynamic factors]
   </negotiability_guide>

6. Output schema specification
   <output_schema>
   [JSON schema with field descriptions and examples]
   </output_schema>

7. Few-shot examples (2-3)
   <examples>
   <example>
   [Complete input/output example for a SaaS agreement]
   </example>
   <example>
   [Complete input/output example for an NDA]
   </example>
   </examples>

8. Self-check rules
   <self_check>
   Before outputting your final JSON, verify:
   1. Every substantive clause has been assessed
   2. Every critical/notable finding has currentLanguage + suggestedLanguage
   3. Every anchorId references a real ¶ marker from the document
   4. No duplicate findings for the same clause
   5. Missing clause findings have insertAfter anchorId
   6. Executive summary accurately reflects findings
   </self_check>
```

### User Message Structure

Per Anthropic long-context best practice: document at TOP, instructions at BOTTOM.

```
<contract>
[¶-anchored markdown — full document]
</contract>

<context>
Your position: {callerParty} ({partyNames.internal})
Counterparty: {partyNames.counterparty}
{contractType hint if known}
</context>

Analyze this contract. Identify all risks, one-sided language, and missing provisions.
For each finding, provide specific replacement language with paragraph anchors.
Respond with valid JSON only, matching the schema above.
```

---

## API Changes

### Analyze Route

`POST /api/contracts/[contractId]/ai/analyze`

The existing route already supports a `features` array in the request body. Add `"review"` as a valid feature type.

Changes to the route handler:
1. When `features` includes `"review"`, call `extractForAiWithAnchors()` instead of `extractForAi()`
2. Pass `includeAnchors: true` to get the anchor map
3. Return `anchorMap` in the response alongside results

```typescript
// Response shape when review is requested
{
  docVersion: string;
  results: Array<{
    feature: "review";
    result: ContractReviewResult;
  }>;
  anchorMap: AnchorMap;  // NEW: only present when review feature is included
  errors: Array<{ feature: string; error: string }>;
}
```

### Cached Route

`GET /api/contracts/[contractId]/ai/cached`

When returning cached review results, the anchor map must be **recomputed** (not cached), because anchor positions depend on the current document state. The route must:
1. Check if cached results exist for current docVersion
2. If yes, re-run extraction with anchors to rebuild the position map
3. Return both cached results + fresh anchor map

This is cheap — extraction is a synchronous tree walk, ~5ms for a 50-page doc.

---

## Pipeline Changes

### Config

Add to `apps/web/lib/ai/config.ts`:

```typescript
export const AI_MODELS: Record<AiFeatureType, string> = {
  // ... existing
  review: "claude-sonnet-4-6",
};

export const AI_MAX_TOKENS: Record<AiFeatureType, number> = {
  // ... existing
  review: 32768,  // Large — combined output for all findings
};

// Review uses adaptive thinking (configured in pipeline, not here)
export const AI_THINKING_CONFIG: Partial<Record<AiFeatureType, object>> = {
  review: { type: "adaptive" },
};

export const AI_EFFORT_CONFIG: Partial<Record<AiFeatureType, string>> = {
  review: "high",
};
```

### Pipeline Router

Add case in `getPrompt()` in `apps/web/lib/ai/pipeline.ts`:

```typescript
case "review":
  return buildReviewPrompt({
    markdown: request.markdown,
    metadata: request.metadata,
    callerParty: request.callerParty,
    partyNames: request.partyNames,
  });
```

### Thinking Configuration

The `runFeature()` function needs to pass thinking/effort config to the Claude API call when the feature supports it:

```typescript
const thinkingConfig = AI_THINKING_CONFIG[feature];
const effortConfig = AI_EFFORT_CONFIG[feature];

const response = await client.messages.create({
  model: AI_MODELS[feature],
  max_tokens: AI_MAX_TOKENS[feature],
  ...(thinkingConfig ? { thinking: thinkingConfig } : {}),
  ...(effortConfig ? { output_config: { effort: effortConfig } } : {}),
  system: prompt.system,
  messages: [{ role: "user", content: prompt.user }],
});
```

---

## Frontend Changes

### Hook: useAiAnalysis

Extend the existing hook in `apps/web/components/editor/hooks/useAiAnalysis.ts`:

```typescript
// New state for contract review
const [reviewResult, setReviewResult] = useState<ContractReviewResult | null>(null);
const [anchorMap, setAnchorMap] = useState<AnchorMap | null>(null);

// New method
async function analyzeReview() {
  setStatus("loading");
  const response = await fetch(`/api/contracts/${contractId}/ai/analyze`, {
    method: "POST",
    body: JSON.stringify({ features: ["review"] }),
  });
  const data = await response.json();
  // ... error handling, same pattern as existing triage
  setReviewResult(data.results[0].result);
  setAnchorMap(data.anchorMap);
  setStatus("success");
}
```

### New Components

| Component | Purpose |
|---|---|
| `AIReviewPanel.tsx` | Tab content for AI Review — summary bar + finding cards list + acceptable summary |
| `AIReviewSummaryBar.tsx` | Risk level, counts, executive summary (collapsible) |
| `ReviewFindingCard.tsx` | Single finding card — collapsed/expanded, Apply/Dismiss actions |
| `ApplyConfirmation.tsx` | Inline confirmation popover when user clicks Apply |

### Tab Integration

Modify `AnnotationsPanel.tsx` to add tab switching:

```typescript
const [activeTab, setActiveTab] = useState<"annotations" | "ai-review">("annotations");

// Tab bar at the top
<div className="tab-bar">
  <button onClick={() => setActiveTab("annotations")}>Annotations</button>
  <button onClick={() => setActiveTab("ai-review")}>
    AI Review {reviewResult && <Badge count={criticalCount + notableCount} />}
  </button>
</div>

// Tab content
{activeTab === "annotations" ? <AnnotationsList /> : <AIReviewPanel />}
```

### Apply Flow Implementation

```typescript
async function handleApply(finding: ReviewFinding) {
  if (!anchorMap || !editor) return;

  const anchor = anchorMap[finding.anchorId];
  if (!anchor) {
    toast.error("Could not locate this clause in the document.");
    return;
  }

  // Navigate to the anchor position
  const nodePos = resolveAnchorToPos(editor, anchor);
  if (nodePos === null) {
    toast.error("Could not locate this clause in the document.");
    return;
  }

  // For replacement findings (currentLanguage → suggestedLanguage)
  if (finding.currentLanguage) {
    // Find exact text within the anchored node
    const nodeText = editor.state.doc.textBetween(nodePos.from, nodePos.to);
    const matchIndex = nodeText.indexOf(finding.currentLanguage);

    if (matchIndex === -1) {
      toast.error("Text has changed — could not match. Try re-analyzing.");
      return;
    }

    // Scroll to match, highlight, show confirmation
    const from = nodePos.from + matchIndex;
    const to = from + finding.currentLanguage.length;
    scrollToAndHighlight(editor, from, to);
    setConfirmation({ finding, from, to });
  }

  // For missing clause findings (insert new text)
  if (finding.category === "missing" && finding.insertAfter) {
    const insertAnchor = anchorMap[finding.insertAfter];
    if (!insertAnchor) return;
    const insertPos = resolveAnchorToPos(editor, insertAnchor);
    scrollToPos(editor, insertPos.to);
    setConfirmation({ finding, insertAt: insertPos.to });
  }
}

async function confirmApply(confirmation: Confirmation) {
  const { finding, from, to, insertAt } = confirmation;

  if (from !== undefined && to !== undefined && finding.suggestedLanguage) {
    // Create deletion mark on current text
    editor.chain()
      .setTextSelection({ from, to })
      .setDeletionMark({ redlineId: newMarkId(), authorName: currentUser.name })
      .run();

    // Insert new text with insertion mark after the deletion
    editor.chain()
      .insertContentAt(to, finding.suggestedLanguage)
      .setTextSelection({ from: to, to: to + finding.suggestedLanguage.length })
      .setInsertionMark({ redlineId: newMarkId(), authorName: currentUser.name })
      .run();

    // Create redline records in DB (via existing useRedlines hook)
    await createRedlinePair(/* ... */);
  }

  if (insertAt !== undefined && finding.suggestedLanguage) {
    // Insert new clause text with insertion mark
    editor.chain()
      .insertContentAt(insertAt, "\n\n" + finding.suggestedLanguage)
      // ... set insertion mark on the new text
      .run();

    await createRedline(/* ... */);
  }

  // Update finding card state
  markFindingAsApplied(finding.anchorId);
}
```

---

## Testing Strategy

### Layer 1: Unit Tests (automated, run in CI)

**Extraction + anchoring:**
- ¶ markers are emitted for every block-level node
- Anchor map contains correct node paths
- Plain documents (no redlines) produce clean markdown with anchors
- Tables, lists, nested structures get anchors on their constituent paragraphs
- Anchor counter is sequential and gap-free

**Schema validation:**
- `contractReviewResultSchema` validates well-formed output
- Rejects missing required fields (anchorId, severity, finding)
- Accepts nullable fields (currentLanguage, suggestedLanguage, fallbackLanguage)
- Edge cases: empty findings array, all-acceptable result, no pre-signing alerts

**Prompt building:**
- `buildReviewPrompt()` produces valid system + user message pair
- Contract-type checklist is conditionally included
- Party context is injected correctly
- Long documents don't exceed token limits (check against AI_SIZE_LIMITS)

### Layer 2: Integration Tests (automated, may call real API)

**Pipeline end-to-end:**
- Real contract markdown → `analyzeContract({ features: ["review"] })` → valid result
- Output parses against Zod schema
- anchorIds in the output are a subset of anchors in the extraction
- At least one finding with severity "critical" or "notable" for a known-risky contract
- Executive summary is non-empty and < 500 chars

**Cache round-trip:**
- Analysis result → `cacheAnalysis()` → `getCachedAnalyses("review")` → identical result
- Cache miss for different docVersion
- Cache miss for different party

### Layer 3: Eval Suite (manual first, automated later)

**After v1 ships and manual testing confirms quality:**
- Build eval dataset: 5-10 real contracts with expert-annotated findings
- Precision: what % of AI findings are correct? Target: >85%
- Recall: what % of expert-identified risks did the AI find? Target: >90%
- Suggestion quality: graded by lawyer as (a) correct + useful, (b) correct + generic, (c) wrong/harmful. Target: <5% category (c)
- Anchor accuracy: what % of anchorIds map to the correct clause? Target: >98%
- Snapshot regression: future prompt changes must not regress on these contracts

---

## File Structure

```
apps/web/
├── lib/ai/
│   ├── extract.ts              # MODIFY: add ¶ anchors + anchorMap
│   ├── schemas.ts              # MODIFY: add contractReviewResultSchema
│   ├── config.ts               # MODIFY: add review model/tokens/thinking config
│   ├── pipeline.ts             # MODIFY: add review case in getPrompt(), thinking config
│   └── prompts/
│       ├── triage.ts           # EXISTING
│       └── review.ts           # NEW: contract review prompt builder
├── components/editor/
│   ├── AnnotationsPanel.tsx    # MODIFY: add tab bar (Annotations | AI Review)
│   ├── AIReviewPanel.tsx       # NEW: AI Review tab content
│   ├── AIReviewSummaryBar.tsx  # NEW: risk level + counts + executive summary
│   ├── ReviewFindingCard.tsx   # NEW: finding card component
│   ├── ApplyConfirmation.tsx   # NEW: inline confirmation for Apply
│   └── hooks/
│       └── useAiAnalysis.ts    # MODIFY: add analyzeReview(), reviewResult state
├── app/api/contracts/[contractId]/ai/
│   ├── analyze/route.ts        # MODIFY: support "review" feature, return anchorMap
│   └── cached/route.ts         # MODIFY: recompute anchorMap for cached results
└── tests/unit/ai/
    ├── extract-anchors.test.ts # NEW: ¶ marker + anchorMap tests
    ├── review-schema.test.ts   # NEW: Zod schema validation tests
    └── review-prompt.test.ts   # NEW: prompt builder tests

packages/db/src/schema/
└── contract-ai-analyses.ts     # MODIFY: add "review" to AI_FEATURE_TYPES
```

---

## Performance Estimates

| Metric | Value |
|---|---|
| Extraction time (50-page doc) | ~5-10ms (synchronous tree walk) |
| Claude API latency (adaptive thinking, high effort) | 10-20 seconds |
| Input tokens (contract + system prompt) | ~25-30k |
| Output tokens (all findings) | ~8-12k |
| Thinking tokens (adaptive) | ~5-15k (not billed at output rate) |
| Cost per analysis | ~$0.20-0.35 |
| Cache hit response time | <100ms (DB query + extraction recompute) |
| Apply confirmation → redline creation | <50ms (local Tiptap operations) |

---

## Security

- **Auth:** All routes use `resolveContractAccess()`. No unauthenticated analysis.
- **Party isolation:** Extraction respects party visibility. Internal comments from the counterparty's side are never included in your analysis.
- **Cache isolation:** Cache key includes `party`. Your analysis and the counterparty's analysis are stored separately.
- **No cross-org leakage:** Analysis results are scoped to `contractId`. No org-level queries.
- **PII in findings:** AI findings may quote contract text containing names, amounts, dates. Shown only to authorized users per existing access controls.
- **API key:** Anthropic API key is server-side only. Never exposed to frontend.

---

## Migration Notes

- **No database migration needed.** The `contract_ai_analyses` table already supports arbitrary feature types as text. Adding `"review"` is a code-only change.
- **No breaking changes to existing triage.** The review feature is additive — triage continues to work independently.
- **Extraction backward compatibility.** `extractForAi()` gets an optional `includeAnchors` parameter (default false). Existing triage calls are unaffected.
