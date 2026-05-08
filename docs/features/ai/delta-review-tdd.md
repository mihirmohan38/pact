# AI Delta Review — TDD

**Feature:** Incremental contract analysis scoped to changes since a user-defined baseline
**PRD:** `docs/features/ai/delta-review-prd.md`
**Status:** Spec complete — not started
**Date:** 2026-03-18

---

## Technical Decisions

| Decision | Choice | Rationale |
|---|---|---|
| **Analysis storage** | Append-only rows, no overwrites | Preserves full audit trail. Historical analyses are immutable. Each row is self-contained with its own findings and actions. |
| **Unique constraint** | Drop `uq_ai_analysis` on (contractId, docVersion, feature, party) | Replaced with a non-unique index. Multiple analyses per contract are now expected. |
| **Delta scope** | Full contract in prompt, delta-only output | AI needs full context to catch interaction effects (e.g., deleted clause weakens indemnity elsewhere). Prompt instructs "focus findings on filtered changes." |
| **Filter dimensions** | Party filter + time filter (independently or combined) | Party-first on upload (user knows their own contract, just wants counterparty changes). Time-first on subsequent reviews (since last analysis). Both can be combined. |
| **Baseline mechanism** | User-selected date/time (optional) | More flexible than auto-detect. Default suggestion is last analysis timestamp. Not required when party filter is the primary scope. |
| **Change detection** | Filter redlines/comments by `createdAt` >= baseline | Redlines and comments have `createdAt` timestamps in DB. For imported `.docx` changes, the importer extracts the original `w:date` from OOXML (ISO 8601) — these are the real timestamps from Word/Docs, not the import time. Both Word and Google Docs reliably set `w:date` on tracked changes and comments. The attribute is optional per ECMA-376 spec, so we handle the null case gracefully (treat as post-baseline if no date). |
| **Author extraction** | `w:author` from OOXML `w:ins`/`w:del` and `word/comments.xml` | Already extracted by `docx-importer.ts` (lines 1660, 2021). Currently stored as `authorName` on `ImportedRedline`/`ImportedComment` but not persisted for party detection. |
| **Party classification** | `partyMap` JSONB on `contracts` table | Per-contract. Org member auto-match by display name. Manual classification for unknowns. |
| **Right-side triage linking** | `linkedMarkId` field on finding schema | Delta findings can reference specific redline/comment marks for bubble-to-finding navigation. |
| **Finding actions** | Per-analysis row, frozen on historical views | Same `findingActions` JSONB pattern as v1. Historical rows become read-only in UI (no DB enforcement needed — frontend-only). |
| **Prompt delivery** | Batch API (same as full review) | Delta reviews may still take 30–60s for complex interactions. Batch API avoids Vercel timeout. |

---

## Architecture

### Data flow — delta review

```
User selects filter(s):
  Party filter: "counterparty" (from partyMap)
  Time filter: baseline date (optional)
        │
        ▼
┌─────────────────────────┐
│ Compute change summary   │  ← Query redlines/comments matching active filters:
│ (redlineCount, comments, │     WHERE (partyFilter → author IN counterparty names)
│  wordDelta)              │     AND/OR (timeFilter → createdAt >= baseline)
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ Extract full markdown    │  ← Same as full review (extract.ts)
│ + annotate delta context │  ← Mark filtered changes with [DELTA] tags
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ Build prompt             │  ← System prompt unchanged (CUAD, checklists)
│ + delta instruction block│  ← "Focus on changes by {counterparty authors}"
│                          │     and/or "after {date}"
│ + partyMap context       │  ← "Jane Smith = counterparty, Bob = counterparty"
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ Anthropic Batch API      │  ← Same pipeline, same model (Sonnet 4.6)
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ Store as new analysis row│  ← analysisType="delta", filters stored
│ (append, never overwrite)│     changeSummary JSONB populated
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ Frontend renders         │  ← History dropdown, finding cards, triage badges
└─────────────────────────┘
```

### Data flow — party detection (on upload)

```
.docx upload
     │
     ▼
┌─────────────────────────┐
│ docx-importer extracts   │  ← Already extracts authorName from w:author
│ unique author names      │
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ Auto-classify org members│  ← Match authorName against org.members[].name
│ Flag unknowns            │     (case-insensitive, trimmed)
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ Onboarding step          │  ← Show unclassified authors with toggle
│ (skippable)              │     [Counterparty | Your team]
└────────────┬────────────┘
             │
             ▼
┌─────────────────────────┐
│ Persist partyMap on      │  ← { "Jane Smith": "counterparty", ... }
│ contracts table          │
└─────────────────────────┘
```

---

## Data Model Changes

### 1. `contract_ai_analyses` — new columns

```typescript
// packages/db/src/schema/contract-ai-analyses.ts

// New enum for analysis type
export const analysisTypeEnum = pgEnum('analysis_type', ['full', 'delta']);

// Add columns to contractAiAnalyses table:
analysisType: analysisTypeEnum('analysis_type').notNull().default('full'),
baselineDate: timestamp('baseline_date'),           // null for full reviews or party-only deltas
partyFilter: text('party_filter'),                  // 'counterparty' | 'internal' | null (null = no party filter)
changeSummary: jsonb('change_summary'),              // { redlinesAdded, commentsAdded, wordsChanged }
```

### 2. `contract_ai_analyses` — index changes

```typescript
// DROP: uq_ai_analysis unique index on (contractId, docVersion, feature, party)
// KEEP as non-unique index for fast lookups

// ADD: index for history listing (newest first)
idx_ai_analyses_history: index('idx_ai_analyses_history')
  .on(table.contractId, table.feature, table.party, table.createdAt.desc()),
```

### 3. `contracts` — new column

```typescript
// packages/db/src/schema/contracts.ts

partyMap: jsonb('party_map').$type<Record<string, 'internal' | 'counterparty'>>(),
reviewIntent: text('review_intent').$type<'full' | 'delta'>(),  // Set during upload onboarding
initialBaselineDate: timestamp('initial_baseline_date'),          // When user last reviewed (if intent = delta)
```

### 4. Migration

```sql
-- Add analysis_type enum
CREATE TYPE analysis_type AS ENUM ('full', 'delta');

-- Add new columns (all nullable/defaulted — backwards compatible)
ALTER TABLE contract_ai_analyses
  ADD COLUMN analysis_type analysis_type NOT NULL DEFAULT 'full',
  ADD COLUMN baseline_date TIMESTAMPTZ,
  ADD COLUMN party_filter TEXT,         -- 'counterparty' | 'internal' | null
  ADD COLUMN change_summary JSONB;

-- Drop unique constraint, replace with non-unique index
DROP INDEX IF EXISTS uq_ai_analysis;
CREATE INDEX idx_ai_analysis_lookup
  ON contract_ai_analyses (contract_id, doc_version, feature, party);

-- Add history listing index
CREATE INDEX idx_ai_analyses_history
  ON contract_ai_analyses (contract_id, feature, party, created_at DESC);

-- Add partyMap and reviewIntent to contracts
ALTER TABLE contracts ADD COLUMN party_map JSONB;
ALTER TABLE contracts ADD COLUMN review_intent TEXT;           -- 'full' | 'delta' | null
ALTER TABLE contracts ADD COLUMN initial_baseline_date TIMESTAMPTZ;  -- when user last reviewed (if delta)

-- Backfill: all existing rows are 'full' (already the default)
```

**Rollback:** Drop new columns and re-create the unique constraint. No data loss since we only added columns.

---

## Schema Changes

### 1. Change summary schema

```typescript
// apps/web/lib/ai/schemas.ts

export const changeSummarySchema = z.object({
  redlinesAdded: z.number().int().nonnegative(),
  commentsAdded: z.number().int().nonnegative(),
  wordsChanged: z.number().int().nonnegative(),  // approximate, from text diff
});

export type ChangeSummary = z.infer<typeof changeSummarySchema>;
```

### 2. Extended finding schema — `linkedMarkId`

```typescript
// apps/web/lib/ai/schemas.ts

// Add to base finding fields (all categories):
linkedMarkId: z.string().nullable(),  // UUID of the redline/comment mark this finding references
```

For the flat schema (Claude output), `linkedMarkId` is always `""` (empty string) — Claude doesn't know mark UUIDs. The **post-processing layer** matches findings to marks:

1. Finding references a paragraph anchor (e.g., `¶7`).
2. Post-processor checks if any post-baseline redline/comment exists at that anchor.
3. If exactly one match, set `linkedMarkId` to that mark's UUID.
4. If multiple matches or no match, leave `linkedMarkId` as `null`.

### 3. Analysis request — delta fields

```typescript
// apps/web/lib/ai/pipeline.ts — extend AnalysisRequest

export interface AnalysisRequest {
  // ... existing fields ...
  analysisType: 'full' | 'delta';
  baselineDate?: Date;              // Optional — time filter for delta reviews
  partyFilter?: 'counterparty' | 'internal';  // Optional — party filter for delta reviews
  changeSummary?: ChangeSummary;    // Pre-computed, stored on the analysis row
  partyMap?: Record<string, 'internal' | 'counterparty'>;  // From contract.partyMap
}

// At least one of baselineDate or partyFilter is required when analysisType === 'delta'.
// Both can be set simultaneously for combined filtering.
```

### 4. Party map schema

```typescript
// apps/web/lib/ai/schemas.ts

export const partyMapSchema = z.record(
  z.string(),                        // author display name
  z.enum(['internal', 'counterparty']),
);

export type PartyMap = z.infer<typeof partyMapSchema>;
```

---

## Extraction Changes

### 1. Delta annotation in markdown

When `analysisType === 'delta'`, the extraction layer annotates post-baseline changes:

```typescript
// apps/web/lib/ai/extract.ts — new function

export interface DeltaFilter {
  partyFilter?: 'counterparty' | 'internal';  // Filter by party
  baselineDate?: Date;                          // Filter by time
  partyMap?: Record<string, 'internal' | 'counterparty'>;
}

export function annotateDeltaContext(
  markdown: string,
  redlines: RedlineRow[],
  comments: CommentRow[],
  filter: DeltaFilter,
): string {
  // Existing markdown already contains [INSERTED ...] and [DELETED ...] tags.
  // For delta reviews, wrap filtered changes with [DELTA] markers:
  //
  // [DELTA][INSERTED id="abc" by Jane (counterparty) | pending]"new text"[/INSERTED][/DELTA]
  //
  // A change matches the filter if:
  //   partyFilter set → author's party (from partyMap) matches partyFilter
  //   baselineDate set → change.createdAt >= baselineDate (null createdAt → include)
  //   both set → both conditions must be true

  // Also inject a summary block at the top of the user message:
  // [DELTA CONTEXT]
  // Filter: counterparty changes since 2026-01-04
  // Matching changes: 4 redlines, 2 comments
  // Counterparty authors: Jane Smith, Bob Lee
  // [/DELTA CONTEXT]
}
```

### 2. Author extraction from docx — persist unique authors

```typescript
// apps/web/lib/docx-importer.ts — extend ImportResult

export interface ImportResult {
  // ... existing fields ...
  authors: string[];  // Unique author names from tracked changes + comments
}
```

The importer already extracts `authorName` from `w:author` attributes (lines 1660, 2021). We add a de-duplication step at the end of `buildTiptapContent()`:

```typescript
// Collect unique authors from all imported redlines and comments
const allAuthors = new Set<string>();
for (const redline of importedRedlines) {
  if (redline.authorName) allAuthors.add(redline.authorName.trim());
}
for (const comment of importedComments) {
  if (comment.authorName) allAuthors.add(comment.authorName.trim());
}
return {
  ...result,
  authors: Array.from(allAuthors),
};
```

---

## Prompt Changes

### Delta instruction block

Added to the **user message** (not system prompt — keeps system prompt stable for caching):

```
[DELTA REVIEW INSTRUCTIONS]
This is a delta review. Changes marked with [DELTA] tags are the focus of this review.

{if partyFilter}
PARTY FILTER: Focus on changes made by {partyFilter} authors.
The user has already reviewed their own team's work. They need your analysis of what
the other side changed and why it matters.
{/if}

{if baselineDate}
TIME FILTER: Focus on changes made after {baselineDate}.
Changes before this date have been reviewed and accepted.
{/if}

{if partyFilter AND baselineDate}
Combined: analyze only {partyFilter} changes made after {baselineDate}.
{/if}

YOUR TASK:
1. Read the FULL contract for context — you need to understand the whole agreement.
2. Produce findings ONLY for changes marked with [DELTA] tags.
3. If a [DELTA] change makes an unmarked clause newly risky, flag it as an
   interaction effect. Reference both the change location and the affected clause.
4. Do NOT re-flag issues in unmarked text unless a [DELTA] change directly
   affects them.

PARTY CONTEXT:
{partyMap as formatted list, e.g.:
  - Jane Smith: counterparty
  - Bob Lee: counterparty
  - Mihir Patel: your team}

When describing findings, identify which party made the change and why it matters
from the user's perspective.
[/DELTA REVIEW INSTRUCTIONS]
```

### Prompt caching impact

System prompt remains unchanged — prompt caching still works. Delta instructions go in the user message alongside the contract markdown.

---

## API Changes

### 1. `POST /api/contracts/[contractId]/ai/analyze` — extended

**New request fields:**

```typescript
{
  features?: AiFeatureType[];
  analysisType?: 'full' | 'delta';       // default: 'full'
  baselineDate?: string;                  // ISO 8601, optional time filter
  partyFilter?: 'counterparty' | 'internal';  // optional party filter
}
// At least one of baselineDate or partyFilter required when analysisType === 'delta'
```

**New response fields:**

```typescript
{
  // ... existing fields ...
  analysisId: string;                  // UUID of the new analysis row
  analysisType: 'full' | 'delta';
  changeSummary?: ChangeSummary;       // Only for delta reviews
}
```

**Validation:**
- At least one of `baselineDate` or `partyFilter` required when `analysisType === 'delta'`.
- `baselineDate` (if set) must be in the past.
- `baselineDate` (if set) must be after the contract's `createdAt`.
- `partyFilter` (if set) requires `partyMap` to exist on the contract — return 400 with message "Classify authors first" if missing.

### 2. `GET /api/contracts/[contractId]/ai/history` — new route

Returns all analyses for a contract, newest first.

**Response:**

```typescript
{
  analyses: Array<{
    id: string;
    analysisType: 'full' | 'delta';
    baselineDate: string | null;
    partyFilter: 'counterparty' | 'internal' | null;
    createdAt: string;
    feature: AiFeatureType;
    findingCount: number;             // Derived from result JSONB
    changeSummary: ChangeSummary | null;
    findingActions: Record<string, FindingAction>;  // For showing applied/dismissed badges
  }>;
}
```

**Query:**

```sql
SELECT id, analysis_type, baseline_date, created_at, feature,
       jsonb_array_length(result->'findings') as finding_count,
       change_summary, finding_actions
FROM contract_ai_analyses
WHERE contract_id = $1 AND feature = 'review'
ORDER BY created_at DESC;
```

### 3. `GET /api/contracts/[contractId]/ai/analyses/[analysisId]` — new route

Returns a specific historical analysis by ID. Used when user selects from the history dropdown.

**Response:** Same shape as the current cached analysis response, plus `analysisType`, `baselineDate`, `changeSummary`.

### 4. `PATCH /api/contracts/[contractId]/party-map` — new route

Updates the `partyMap` on the contract.

**Request:**

```typescript
{
  partyMap: Record<string, 'internal' | 'counterparty'>;
}
```

**Authorization:** Contract owner or editor role only.

### 5. `POST /api/contracts/[contractId]/ai/analyze` — change summary computation

Before submitting to the Batch API, compute the change summary:

```typescript
async function computeChangeSummary(
  contractId: string,
  filter: { baselineDate?: Date; partyFilter?: string; partyMap?: Record<string, string> },
): Promise<ChangeSummary> {
  // Build WHERE conditions based on active filters
  const redlineConditions = [eq(redlines.contractId, contractId)];
  const commentConditions = [eq(comments.contractId, contractId)];

  if (filter.baselineDate) {
    redlineConditions.push(gte(redlines.createdAt, filter.baselineDate));
    commentConditions.push(gte(comments.createdAt, filter.baselineDate));
  }

  if (filter.partyFilter && filter.partyMap) {
    // Get author names matching the party filter
    const filteredAuthors = Object.entries(filter.partyMap)
      .filter(([, party]) => party === filter.partyFilter)
      .map(([name]) => name);
    redlineConditions.push(inArray(redlines.authorDisplayName, filteredAuthors));
    commentConditions.push(inArray(comments.authorDisplayName, filteredAuthors));
  }

  const [redlineCount] = await db
    .select({ count: count() })
    .from(redlines)
    .where(and(...redlineConditions));

  const [commentCount] = await db
    .select({ count: count() })
    .from(comments)
    .where(and(...commentConditions));

  // Word count: approximate from filtered redline text lengths
  const filteredRedlines = await db
    .select({ proposedText: redlines.proposedText, originalText: redlines.originalText })
    .from(redlines)
    .where(and(...redlineConditions));

  const wordsChanged = filteredRedlines.reduce((sum, r) => {
    const text = r.proposedText || r.originalText || '';
    return sum + text.split(/\s+/).filter(Boolean).length;
  }, 0);

  return {
    redlinesAdded: redlineCount.count,
    commentsAdded: commentCount.count,
    wordsChanged,
  };
}
```

---

## Frontend Changes

### 1. `useAiAnalysis` hook — extend for history

```typescript
// apps/web/components/editor/hooks/useAiAnalysis.ts

// New state:
const [analysisHistory, setAnalysisHistory] = useState<AnalysisHistoryEntry[]>([]);
const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(null);
const [isViewingHistory, setIsViewingHistory] = useState(false);

// New methods:
async function fetchHistory(contractId: string): Promise<void>;
async function selectAnalysis(analysisId: string): Promise<void>;
async function runDeltaReview(opts: {
  baselineDate?: Date;
  partyFilter?: 'counterparty' | 'internal';
}): Promise<void>;
```

### 2. `AnalysisHistoryDropdown` — new component

```typescript
// apps/web/components/editor/ai/AnalysisHistoryDropdown.tsx

interface Props {
  history: AnalysisHistoryEntry[];
  selectedId: string | null;
  onSelect: (analysisId: string) => void;
}

// Renders a dropdown at the top of the AI Review panel.
// Each entry: "{date} — {Full/Delta} review ({N} findings)"
// Selected entry highlighted.
// Historical entries shown with muted styling.
```

### 3. `DeltaReviewTrigger` — new component

```typescript
// apps/web/components/editor/ai/DeltaReviewTrigger.tsx

interface Props {
  hasHistory: boolean;
  lastAnalysisDate: Date | null;
  partyMap: Record<string, 'internal' | 'counterparty'> | null;
  reviewIntent: 'full' | 'delta' | null;
  initialBaselineDate: Date | null;    // From onboarding — pre-populates date picker
  onRunDelta: (opts: { baselineDate?: Date; partyFilter?: 'counterparty' | 'internal' }) => void;
  onRunFull: () => void;
}

// Smart button with context-aware defaults:
// - No history, no partyMap: standard "Review contract" button (full review)
// - No history, partyMap configured: "Review counterparty changes" (party-scoped delta)
//   + optional date picker + "Run full review instead" link
// - History exists: "Review changes" with date picker (time-scoped delta)
//   + optional party filter dropdown + "Run full review instead" link
// - partyMap not configured + history: show nudge "Classify authors for better results"
```

### 4. `PartyClassificationStep` — new onboarding component

```typescript
// apps/web/components/onboarding/PartyClassificationStep.tsx

interface Props {
  authors: string[];                 // From ImportResult.authors
  orgMembers: string[];              // Display names of org members
  onClassify: (partyMap: Record<string, 'internal' | 'counterparty'>) => void;
  onSkip: () => void;
}

// Toggle UI for each author.
// Org members pre-classified with checkmark.
// Unknown authors default to "Counterparty" (safer default for legal context).
```

### 5. `ReviewIntentStep` — new onboarding component

```typescript
// apps/web/components/onboarding/ReviewIntentStep.tsx

interface Props {
  hasTrackedChanges: boolean;         // Only show if the uploaded doc has redlines/comments
  roundDetection: RoundDetectionResult;  // From detectReviewRounds()
  onSelect: (intent: 'full' | 'delta', baselineDate?: Date) => void;
  onSkip: () => void;                 // Defaults to 'full' if skipped
}

// Behavior depends on roundDetection.isClean:
//
// CLEAN ROUNDS (isClean = true):
//   "Have you already reviewed this contract?"
//   ● Yes — just review the changes
//     → reveals round timeline with radio selection
//     → each "your team" round is selectable as a baseline
//     → most recent your-team round pre-selected
//     → label below: "↑ review changes after {date}"
//   ○ No — review the full contract
//
// MESSY DATA (isClean = false):
//   "Have you already reviewed this contract?"
//   ● Yes — just review the changes
//     → shows info message: "Changes from both sides overlap.
//       We recommend a full review."
//   ○ No — review the full contract (recommended)
//
// Only shown when the uploaded .docx has tracked changes or comments.
// If the doc has no tracked changes, skip this step entirely.
// The baselineDate from the selected round is passed alongside intent
// so the first delta review can run immediately with no further config.
```

### 6. `AnnotationCard` — triage badge extension

```typescript
// apps/web/components/editor/annotations/AnnotationCard.tsx

// Extend existing component to accept optional triage data:
interface TriageBadge {
  severity: 'critical' | 'notable' | 'informational';
  summary: string;                    // One-line finding text
  analysisId: string;                 // For "View analysis →" navigation
  findingIndex: number;               // Identifies which spine segment / AIAnalysisBubble to activate
}

// Render below the redline/comment content:
// 🔴 {summary}
//    View analysis →
```

### 6. Finding-to-bubble linking

When a delta review completes, the frontend builds a lookup map:

```typescript
// Map from markId → finding triage data
const triageBadgeMap = new Map<string, TriageBadge>();

for (const [i, finding] of findings.entries()) {
  if (finding.linkedMarkId) {
    triageBadgeMap.set(finding.linkedMarkId, {
      severity: finding.severity,
      summary: finding.finding,
      analysisId: currentAnalysis.id,
      findingIndex: i,
    });
  }
}

// Pass triageBadgeMap to AnnotationsPanel for bubble rendering
```

---

## Docx Import Changes

### 1. Return unique authors from import

```typescript
// apps/web/lib/docx-importer.ts — end of buildTiptapContent()

// After building all content, collect unique author names:
const uniqueAuthors = new Set<string>();
for (const redline of importedRedlines) {
  if (redline.authorName?.trim()) uniqueAuthors.add(redline.authorName.trim());
}
for (const comment of importedComments) {
  if (comment.authorName?.trim()) uniqueAuthors.add(comment.authorName.trim());
}

// Add to ImportResult:
return {
  content,
  metadata,
  comments: importedComments,
  redlines: importedRedlines,
  pageSetup,
  docDefaultFont,
  authors: Array.from(uniqueAuthors),  // NEW
};
```

### 2. Auto-classification helper

```typescript
// apps/web/lib/party-detection.ts — new file

import type { PartyMap } from '@/lib/ai/schemas';

interface ClassificationResult {
  autoClassified: Record<string, 'internal'>;      // Matched org members
  needsClassification: string[];                     // Unknown authors
}

export function autoClassifyAuthors(
  authors: string[],
  orgMemberNames: string[],
): ClassificationResult {
  const normalized = new Map(
    orgMemberNames.map(name => [name.toLowerCase().trim(), name]),
  );

  const autoClassified: Record<string, 'internal'> = {};
  const needsClassification: string[] = [];

  for (const author of authors) {
    const key = author.toLowerCase().trim();
    if (normalized.has(key)) {
      autoClassified[author] = 'internal';
    } else {
      needsClassification.push(author);
    }
  }

  return { autoClassified, needsClassification };
}
```

### 3. Round detection algorithm

```typescript
// apps/web/lib/party-detection.ts

export interface ReviewRound {
  party: 'internal' | 'counterparty';
  startDate: Date;
  endDate: Date;
  redlineCount: number;
  commentCount: number;
}

export interface RoundDetectionResult {
  /** Clean rounds detected — show timeline selector */
  rounds: ReviewRound[];
  /** Suggested baseline dates (end of each "your team" round) */
  suggestedBaselines: Date[];
  /** True if rounds are clean enough for timeline UI, false if messy */
  isClean: boolean;
}

interface TimestampedChange {
  timestamp: Date;
  authorName: string;
  type: 'redline' | 'comment';
}

export function detectReviewRounds(
  changes: TimestampedChange[],
  partyMap: Record<string, 'internal' | 'counterparty'>,
): RoundDetectionResult {
  // 1. Filter out changes with no timestamp or unclassified authors
  const classified = changes
    .filter(c => c.timestamp && partyMap[c.authorName])
    .sort((a, b) => a.timestamp.getTime() - b.timestamp.getTime());

  if (classified.length === 0) {
    return { rounds: [], suggestedBaselines: [], isClean: false };
  }

  // 2. Group consecutive same-party changes into rounds
  const rounds: ReviewRound[] = [];
  let current: ReviewRound = {
    party: partyMap[classified[0].authorName]!,
    startDate: classified[0].timestamp,
    endDate: classified[0].timestamp,
    redlineCount: classified[0].type === 'redline' ? 1 : 0,
    commentCount: classified[0].type === 'comment' ? 1 : 0,
  };

  for (let i = 1; i < classified.length; i++) {
    const change = classified[i];
    const party = partyMap[change.authorName]!;

    if (party === current.party) {
      // Same party — extend current round
      current.endDate = change.timestamp;
      if (change.type === 'redline') current.redlineCount++;
      else current.commentCount++;
    } else {
      // Party switch — close current round, start new one
      rounds.push(current);
      current = {
        party,
        startDate: change.timestamp,
        endDate: change.timestamp,
        redlineCount: change.type === 'redline' ? 1 : 0,
        commentCount: change.type === 'comment' ? 1 : 0,
      };
    }
  }
  rounds.push(current);

  // 3. Determine if rounds are "clean"
  //    Clean = at least 2 rounds, with at least one party transition.
  //    Messy = single round, or rounds where the same party appears
  //    multiple times in a row (shouldn't happen with the algorithm above,
  //    but could if all changes are by one party).
  const hasPartyTransition = rounds.length >= 2 &&
    new Set(rounds.map(r => r.party)).size > 1;
  const isClean = hasPartyTransition;

  // 4. Extract suggested baselines: end of each "your team" round
  //    (that is followed by a counterparty round)
  const suggestedBaselines: Date[] = [];
  for (let i = 0; i < rounds.length - 1; i++) {
    if (rounds[i].party === 'internal' && rounds[i + 1].party === 'counterparty') {
      suggestedBaselines.push(rounds[i].endDate);
    }
  }

  return { rounds, suggestedBaselines, isClean };
}
```

**Algorithm summary:**

| Step | Action |
|---|---|
| 1 | Filter to changes with timestamps + classified authors, sort by time |
| 2 | Walk chronologically, group consecutive same-party changes into rounds |
| 3 | Check cleanliness: need ≥2 rounds with ≥1 party transition |
| 4 | Extract baselines: end of each "your team" round that precedes a counterparty round |

**Cleanliness check — when `isClean = false`:**
- Only one party's changes in the document → no transitions to detect
- No partyMap configured → can't classify authors
- All changes unclassified → same as above

When not clean, the onboarding step shows: "Changes from both sides overlap. We recommend a full review."

---

## Edge Case: Docx Import Timestamps

**Good news:** The `.docx` importer already extracts the **original `w:date` timestamps** from OOXML tracked changes and comments (ISO 8601 format, e.g., `2026-01-04T14:30:00Z`). These are the real timestamps from when the change was made in Word or Google Docs — not the import time. The importer persists these as `createdAt` on the redline/comment DB rows.

This means date-based baseline filtering works correctly even for the first upload. If a user sets a baseline of "Jan 4," they'll see only changes made after Jan 4 in Word/Docs.

**Edge case — missing `w:date`:** The attribute is optional per ECMA-376 spec. If a tracked change or comment has no `w:date`, `createdAt` falls back to the import timestamp. For delta review, changes with no original timestamp are treated as post-baseline (safer to over-include than under-include).

```typescript
// In the extraction layer, when building delta context:
// If redline.createdAt is null (no w:date in source), treat as post-baseline
const isPostBaseline = (createdAt: Date | null, baseline: Date): boolean =>
  createdAt === null || createdAt >= baseline;
```

---

## Testing Strategy

### Unit tests

| Test | Description |
|---|---|
| `autoClassifyAuthors` | Exact match, case-insensitive, trimming, no org members, all org members |
| `detectReviewRounds` — clean | Two parties, alternating rounds → correct round boundaries + suggested baselines |
| `detectReviewRounds` — multiple rounds | 4 rounds (internal→counter→internal→counter) → 2 suggested baselines |
| `detectReviewRounds` — single party | All changes by one party → `isClean: false`, no suggested baselines |
| `detectReviewRounds` — no partyMap match | All authors unclassified → empty rounds, `isClean: false` |
| `detectReviewRounds` — empty input | No changes → empty rounds, `isClean: false` |
| `detectReviewRounds` — no timestamps | Changes with null timestamps filtered out |
| `computeChangeSummary` | Zero changes, only redlines, only comments, mixed, edge: baseline in future |
| `annotateDeltaContext` | Correct [DELTA] wrapping, no false positives on pre-baseline content |
| `isPostBaseline` | Null createdAt → true (treat as post-baseline), date before baseline → false, date after → true |
| `linkedMarkId` post-processor | Single match → linked, multiple matches → null, no match → null |
| `changeSummarySchema` | Valid, missing fields, negative numbers |
| `partyMapSchema` | Valid, empty map, invalid party values |

### Integration tests

| Test | Description |
|---|---|
| **Append-only storage** | Run two analyses on same contract → two rows in DB, both retrievable |
| **History endpoint** | Multiple analyses → returned in newest-first order with correct metadata |
| **Delta analyze route** | Valid delta request → analysis stored with correct type, baseline, summary |
| **Delta analyze validation** | Missing baselineDate → 400, future date → 400, no prior analysis warning |
| **Party map PATCH** | Valid update → persisted, invalid party values → 400, unauthorized → 403 |
| **Docx import authors** | Upload docx with tracked changes → `authors` array in response |
| **Finding actions frozen** | Historical analysis → PATCH to findingActions returns 403 or is ignored |

### Eval tests (real Claude API)

| Test | Description |
|---|---|
| **Delta scope compliance** | Given a contract with pre- and post-baseline changes, verify findings only reference post-baseline content |
| **Interaction effect detection** | Post-baseline deletion of liability cap → finding references both the deletion and the affected indemnity clause |
| **Party attribution** | Findings correctly attribute changes to counterparty vs. your team |
| **Empty delta** | No post-baseline changes → empty findings array, not hallucinated findings |
| **Large delta** | 20+ post-baseline changes → findings cover the most critical ones, no truncation |

### Frontend tests

| Test | Description |
|---|---|
| `AnalysisHistoryDropdown` | Renders entries, selection callback, highlights current |
| `DeltaReviewTrigger` | Shows delta option when history exists, full-only when no history, nudge when no partyMap |
| `PartyClassificationStep` | Toggle state, auto-classified shown, skip callback, submit callback |
| `ReviewIntentStep` — clean rounds | Timeline shows rounds, your-team rounds selectable, most recent pre-selected, date passed on submit |
| `ReviewIntentStep` — messy data | Gold banner shown, "recommended" label on full review option |
| `ReviewIntentStep` — skip | Defaults to full review, no baselineDate |
| `AnnotationCard` triage badge | Renders severity dot + summary, "View analysis →" scrolls to clause and opens AIAnalysisBubble |
| History read-only mode | Action buttons disabled, frozen badges shown with timestamps |

---

## File Structure

```
packages/db/src/schema/
  contract-ai-analyses.ts          ← Add analysisType, baselineDate, changeSummary columns
  contracts.ts                     ← Add partyMap column

apps/web/lib/ai/
  schemas.ts                       ← Add changeSummarySchema, partyMapSchema, linkedMarkId field
  extract.ts                       ← Add annotateDeltaContext(), isPostBaseline()
  pipeline.ts                      ← Extend AnalysisRequest with delta fields
  config.ts                        ← No changes (same model/tokens for delta)

apps/web/lib/
  party-detection.ts               ← NEW: autoClassifyAuthors()
  docx-importer.ts                 ← Extend ImportResult with authors[]

apps/web/app/api/contracts/[contractId]/
  ai/analyze/route.ts              ← Accept analysisType + baselineDate
  ai/history/route.ts              ← NEW: GET analysis history
  ai/analyses/[analysisId]/route.ts ← NEW: GET specific historical analysis
  party-map/route.ts               ← NEW: PATCH partyMap

apps/web/components/
  editor/ai/
    AnalysisHistoryDropdown.tsx     ← NEW: history dropdown selector
    DeltaReviewTrigger.tsx          ← NEW: smart button with date picker
  editor/hooks/
    useAiAnalysis.ts               ← Extend with history, delta methods
  editor/annotations/
    AnnotationCard.tsx              ← Extend with triage badge
  onboarding/
    PartyClassificationStep.tsx     ← NEW: author classification UI
    ReviewIntentStep.tsx            ← NEW: "have you reviewed this?" radio
```

---

## Design Specification

**Governing documents — read before implementing ANY component below:**
- `apps/web/DESIGN.md` — visual rules, color tokens, typography, component specs, anti-patterns
- `docs/voice-and-tone.md` — copy rules, tone map, three-column test, Pact dictionary

Every component below includes explicit refs to the relevant DESIGN.md section and voice tone. Personality level for all delta review UI: **LOW** (product app context). Editor-adjacent components: **MINIMAL**. Onboarding modals: **HIGH**. See PRD → Design Compliance section for the full component-to-design-system mapping table.

### Color mapping

| Element | Token | Value | Rationale |
|---|---|---|---|
| AI Review panel header | `--color-lavender-light` | `#EEEDF7` | AI-related element — lavender only |
| AI badge ("Delta" / "Full") | `bg-lavender-light text-[#7C78B8]` | Per DESIGN.md AI badge spec | AI badge spec |
| History dropdown selected | `--color-lavender-light` | `#EEEDF7` | Active AI context |
| Risk dot: critical | `--color-coral` | `#E8725C` | Risk badge spec |
| Risk dot: notable | `--color-gold` | `#B8860B` | Warning state spec |
| Risk dot: informational | `--color-sage` | `#A3B18A` | Success/info spec |
| Risk badge bg: critical | `bg-coral-light text-[#C4523C]` | Per DESIGN.md risk badges | |
| Risk badge bg: notable | `bg-gold-light text-[#92680B]` | Per DESIGN.md risk badges | |
| Risk badge bg: informational | `bg-sage-light text-primary` | Per DESIGN.md risk badges | |
| Counterparty label | `--text-tertiary` | `#A8A29E` | Metadata tier — not commanding |
| "View analysis →" link | `--primary` | `#1B4332` | Ghost button style |
| Change summary header bg | `--color-lavender-light` | `#EEEDF7` | AI context block |
| Historical view info banner | `--color-gold-light` | `#FDF6E3` | Caution/info state |
| Party toggle: counterparty active | `--color-coral` fill | `#E8725C` | Counterparty = "other side" |
| Party toggle: your team active | `--primary` fill | `#1B4332` | Your side = brand green |

### Typography mapping

| Element | Font | Size | Weight | Tier |
|---|---|---|---|---|
| History dropdown label | Inter | 13px (`text-[13px]`) | 400 | Secondary |
| History dropdown date | JetBrains Mono | 13px (`text-[13px]`) | 400 | Quaternary (mono for dates/versions) |
| Analysis type badge ("Delta" / "Full") | Inter | 11px (`text-[11px]`) | 500, uppercase, `tracking-[0.1em]` | Eyebrow |
| Change summary counts | JetBrains Mono | 13px | 400 | Mono for stats |
| Change summary label | Inter | 14px (`text-sm`) | 400 | Secondary |
| Triage summary (one-line) | Inter | 14px (`text-sm`) | 400 | Secondary |
| "View analysis →" link | Inter | 12px (`text-xs`) | 500 | Tertiary |
| Counterparty label on bubble | Inter | 11px (`text-[11px]`) | 500, uppercase, `tracking-[0.1em]` | Eyebrow |
| Finding count in dropdown | JetBrains Mono | 13px | 400 | Mono for counts |
| Historical badge ("Applied Mar 5") | Inter | 12px (`text-xs`) | 400 | Tertiary |
| Party classification author name | Inter | 16px (`text-base`) | 500 | Primary |
| Party classification org hint | Inter | 12px (`text-xs`) | 400 | Tertiary |

### Component specs

#### AnalysisHistoryDropdown

```
DESIGN.md ref: Cards → Default (bg-surface, rounded-xl, shadow-warm), Badges (AI badge spec),
               Text hierarchy (4-tier), Shadows (warm-tinted only)
Voice ref: Neutral tone, dates in "Mar 14" format (voice guide Numbers section)
Personality: LOW (DESIGN.md → AI findings context)

Container: bg-surface border border-border-default rounded-xl shadow-warm-lg
  Max height: 280px, overflow-y-auto
  Width: 260px

Each entry:
  Padding: px-4 py-3
  Border bottom: border-b border-border-subtle (except last)
  Hover: bg-paper
  Selected: bg-lavender-light

  Layout:
    Row 1: [AI badge "DELTA" or "FULL"] [date in mono]
    Row 2: "{N} findings" in tertiary text
    Row 3 (historical only): action summary in quaternary ("8 applied · 3 dismissed")

Trigger button:
  Style: ghost button with chevron
  Text: "{date} — {type}" in text-sm
  Chevron: 12px, text-tertiary, rotates 180° on open (150ms ease-out)
```

#### DeltaReviewTrigger (smart button)

```
DESIGN.md ref: Buttons (primary, ghost), Inputs (date picker), Toast (gold nudge banner)
Voice ref: Neutral tone, button labels use verbs the user wants (Rule 1):
           "Review counterparty changes" not "Analyze delta"
           "Run full review instead" not "Switch to comprehensive mode"
Personality: MINIMAL (DESIGN.md → Editor context)

reviewIntent = 'full' OR no tracked changes:
  Standard primary button: "Review contract"
  bg-primary text-primary-foreground rounded-lg px-5 py-2.5

reviewIntent = 'delta', partyMap configured (first upload, user said "already reviewed"):
  Split layout:
    Primary action: "Review counterparty changes" (primary button style)
    Below: counterparty names row
      Label: "Counterparty" in text-xs text-tertiary
      Names: "Jane Smith, Bob Lee" in text-sm text-secondary
    Below: optional date picker row
      Label: "Since" in text-xs text-tertiary
      Date input: border border-border-default rounded-lg px-3 py-2 text-[15px]
      Placeholder: "Optional — leave blank for all counterparty changes"
    Below: "Run full review instead" ghost link (text-xs text-tertiary hover:text-primary)

reviewIntent = 'delta', no partyMap:
  Split layout:
    Primary action: "Review changes" (primary button style)
    Below: date picker row (required — no party filter available)
    Below: "Run full review instead" ghost link
    Below: gold nudge banner "Classify authors for better results"

History exists state:
  Split layout:
    Primary action: "Review changes" (primary button style)
    Below: date picker row
      Label: "Since" in text-xs text-tertiary
      Date input: border border-border-default rounded-lg px-3 py-2 text-[15px]
      Default value: last analysis date, formatted "Mar 14, 2026"
    Below (if partyMap configured): party filter row
      Label: "By" in text-xs text-tertiary
      Segmented control: [All | Counterparty] — default "All"
    Below: "Run full review instead" ghost link (text-xs text-tertiary hover:text-primary)

  PartyMap nudge (when not configured, history exists):
    Gold-light banner below button: bg-gold-light rounded-lg px-4 py-2.5
    Text: "Classify authors for better results" in text-sm text-[#92680B]
    Left accent: 4px gold bar (matching toast pattern)
```

#### PartyClassificationStep (onboarding)

```
DESIGN.md ref: Modals (bg-white rounded-2xl shadow-warm-xl max-w-[420px] p-6),
               Buttons (primary + ghost), Badges & status indicators
Voice ref: Guidance tone (patient, encouraging), Caveat allowed (onboarding context)
Personality: HIGH (DESIGN.md Context-specific levels → Onboarding)

Container: bg-white rounded-2xl shadow-warm-xl max-w-[420px] p-6 (modal spec)
Personality level: HIGH (onboarding context — Caveat allowed for hints)

Header:
  H4 Lora 22px/600: "Who made these changes?"
  Body Inter 14px text-secondary: "We found tracked changes and comments from these people."

Author list:
  Each row: border-b border-border-subtle py-4
  Author name: Inter 16px/500 text-primary
  Toggle: segmented control, rounded-lg
    Active segment: filled (coral for counterparty, primary for your team)
    Inactive segment: bg-paper text-secondary
    Transition: 150ms ease-out
    Height: 32px
    Text: Inter 13px/500

  Auto-classified row:
    Author name + checkmark icon (sage)
    Subtitle: "Part of your team" in text-xs text-tertiary
    No toggle — read-only with muted styling

Footer:
  Primary button: "Continue" (standard primary spec)
  Ghost button: "Skip for now" (ghost spec)
  Hint in Caveat 16px text-tertiary: "you can always do this later"
```

#### ReviewIntentStep (onboarding)

```
DESIGN.md ref: Modals, Inputs (border border-border-default rounded-lg px-3 py-2.5,
               focus: border-primary ring-[3px] ring-primary/10), Buttons, Toast (for gold banner)
Voice ref: Guidance tone, Caution tone (for messy data banner)
Personality: HIGH (DESIGN.md Context-specific levels → Onboarding)
Anti-pattern #4: NO bg-primary/5 on selected radio — use ring-[3px] ring-primary/10 instead

Container: bg-white rounded-2xl shadow-warm-xl max-w-[420px] p-6 (modal spec)
Personality level: HIGH (onboarding context)

Header:
  H4 Lora 22px/600: "How should we review?"
  Body Inter 14px text-secondary: "Have you already reviewed this contract?"

Radio options:
  Each option: border border-border-default rounded-xl p-4 cursor-pointer
    Selected: border-primary ring-[3px] ring-primary/10
    (note: bg-primary/5 is an anti-pattern per DESIGN.md. Use ring instead.)
  Radio circle: 18px, border-2 border-border-default
    Selected: border-primary with 10px primary fill
  Label: Inter 16px/500 text-primary
  Description: Inter 14px/400 text-secondary mt-1

  "Yes" option — expanded state (clean rounds detected):
    Round timeline revealed with slide-down animation (200ms ease-out):
      Label: "Review changes after:" in Inter 13px text-secondary mt-3

      Timeline container: border border-border-default rounded-lg p-3 mt-2
        Vertical line: 2px bg-border-default, left-aligned at 12px

        Each round:
          Your team rounds: selectable (radio)
            Radio circle: 18px, left of timeline line
            Label: "{date range} · Your team" in Inter 14px/500 text-primary
            Stats: "{N} redlines · {N} comments" in Inter 12px text-tertiary
            Selected: border-primary ring highlight

          Counterparty rounds: not selectable (display only)
            Dot: 8px coral circle, left of timeline line
            Label: "{date range} · Counterparty" in Inter 14px/400 text-secondary
            Stats: "{N} redlines · {N} comments" in Inter 12px text-tertiary

        Most recent your-team round: pre-selected
        Below selected round: "↑ review changes after {date}" in Inter 12px text-primary

  "Yes" option — expanded state (messy data):
    Info banner: bg-gold-light rounded-lg px-4 py-2.5 mt-3
      Left accent: 4px solid gold bar
      Text: "Changes from both sides overlap. We recommend a full review."
        Inter 14px text-[#92680B]

Footer:
  Primary button: "Continue" (standard primary spec)
    Disabled if "Yes" selected but no round chosen (clean) or shown (messy)
  Ghost button: "Skip for now" (ghost spec — defaults to full review)
  Hint in Caveat 16px text-tertiary: "you can always switch later"

Animation:
  Timeline/banner reveal: height 0→auto + opacity 0→1, 200ms ease-out
  Radio selection: border color transition 150ms ease-out (swift tier)
  Round entries: stagger 80ms (matches scroll reveal pattern)
```

#### Counterparty label on AnnotationCard

```
DESIGN.md ref: Badges & status indicators → Eyebrow spec
Voice ref: Neutral tone, Pact dictionary ("Counterparty" not "Other side")

Position: above the existing author name in the annotation bubble
  (replaces or augments the author line when partyMap classifies author as counterparty)

Layout:
  Eyebrow: "COUNTERPARTY" in text-[11px] font-medium uppercase tracking-[0.1em] text-tertiary
  Author name stays as-is below: "Jane Smith" in existing style

  Only shown when:
    - partyMap exists on the contract
    - The redline/comment author is classified as counterparty
    - A delta review has been run (not shown before any AI review)
```

#### Triage badge on AnnotationCard

```
DESIGN.md ref: Badges & status indicators → Status dot (8px colored circle + text)
Voice ref: Neutral tone — one-line finding summary, "View analysis →" (specific verb, Rule 2)
Accessibility ref: Color never the only indicator — dot always paired with text summary

Position: inserted below existing redline/comment content, above action buttons.
Divider: border-t border-border-subtle mt-3 pt-3
  (DESIGN.md ref: Dividers — 1px border-b border-border-default only)

Layout:
  Row 1: [risk dot 8px] [one-line summary in text-sm text-secondary]
    Risk dot + text ensures accessibility (not color-only)
  Row 2: "View analysis →" in text-xs text-primary font-medium
    Hover: underline (ghost button behavior per DESIGN.md Buttons → Ghost)
    Click: scrolls to clause, activates the spine segment, opens AIAnalysisBubble
           (existing v2 interaction pattern)

Risk dot colors (DESIGN.md ref: Badges & status indicators → Risk levels):
  critical: bg-coral (#E8725C, 8px circle) — matches Risk: High badge
  notable: bg-gold (#B8860B, 8px circle) — matches Risk: Medium badge
  informational: bg-sage (#A3B18A, 8px circle) — matches Risk: Low badge

Animation: fade-in 300ms ease-out (DESIGN.md: Smooth tier, matches AI findings stagger)

Anti-patterns verified:
  - NOT a nested card (inline within existing AnnotationCard, not wrapped in its own card)
  - Coral used for risk meaning only, not decoration
  - Max two text tiers (secondary for summary, tertiary for link)
```

#### Change summary header

```
DESIGN.md ref: Personality tokens → Lavender (AI-related ONLY), Typography → Mono (stats/counts)
Voice ref: Neutral tone — crisp, efficient, no filler
Personality: LOW (DESIGN.md → AI findings context)

Position: top of the AI Review tab in the right-side area
  (the dashboard/overview before entering focus mode on a specific finding)
Container: bg-lavender-light rounded-lg px-4 py-3 mb-4

Layout:
  Row 1: "Changes since {date}" in Inter 12px/500 text-[#7C78B8] (AI accent)
  Row 2: "{N} redlines · {N} comments · ~{N} words changed"
    Numbers in JetBrains Mono 13px
    Separators (·) in text-tertiary
    Labels in Inter 13px text-secondary
```

#### Historical view banner

```
DESIGN.md ref: Toast notifications → gold variant (4px left accent + bg-gold-light)
Voice ref: Caution tone — direct, clear, empathetic. "Viewing review from {date}." not
           "You are currently in historical analysis read-only mode."
Personality: LOW

Position: top of the AI Review tab when viewing a historical analysis
Container: bg-gold-light rounded-lg px-4 py-3 mb-4
Left accent: 4px solid gold bar

Text: "Viewing review from {date}. Actions are read-only."
  Inter 14px text-[#92680B]
```

#### Frozen action badges (historical view)

```
DESIGN.md ref: Badges & status indicators (status dot pattern), Personality tokens
               (sage for success/applied, gold for warning/risk-accepted, paper for neutral/dismissed)
Voice ref: Neutral tone — past tense, no "successfully" (Rule 3). "Applied Mar 5" not
           "Successfully applied on March 5th"
Date format: "Mar 5" per voice guide Numbers section (not "March 5, 2026")

Replaces interactive [Apply] [Dismiss] buttons on finding cards.

Applied: bg-sage-light rounded-md px-2.5 py-1
  Text: "Applied {date}" in Inter 12px text-primary
  Left: checkmark icon 14px sage

Dismissed: bg-paper rounded-md px-2.5 py-1
  Text: "Dismissed {date}" in Inter 12px text-tertiary
  Left: x-circle icon 14px text-tertiary

Risk accepted: bg-gold-light rounded-md px-2.5 py-1
  Text: "Risk accepted {date}" in Inter 12px text-[#92680B]
  Left: shield icon 14px gold

Date format: "Mar 5" (voice guide: short relative dates for recent, absolute for older)
```

### Animation specs

| Element | Animation | Duration | Easing | Notes |
|---|---|---|---|---|
| History dropdown open | scaleY(0.95) → 1 + opacity | 200ms | ease-out | Match modal enter pattern |
| History entry hover | bg transition | 150ms | ease-out | Swift tier |
| Triage badge appear | opacity 0→1 + translateY(4px→0) | 300ms | spring | Match AI findings reveal |
| Party toggle switch | segment slide + color | 250ms | spring | Match toggle switch spec |
| Change summary appear | opacity 0→1 | 300ms | ease-out | Smooth tier |
| Historical banner appear | opacity 0→1 | 200ms | ease-out | Swift tier |
| Date picker open | scaleY(0.95) → 1 | 200ms | ease-out | Match dropdown pattern |

### Copy — voice-validated

All copy follows Pact voice: confident, warm, clear, helpful. Tone: **neutral** for routine actions, **guidance** for onboarding/first-time, **caution** for historical read-only.

| Context | Copy | Tone | Notes |
|---|---|---|---|
| Delta button (party-scoped) | "Review counterparty changes" | Neutral | First upload with partyMap. Verb the user wants. |
| Delta button (time-scoped) | "Review changes" | Neutral | Subsequent reviews. Not "Analyze delta." |
| Full review fallback | "Run full review instead" | Neutral | Ghost link, lowercase |
| Date picker label | "Since" | Neutral | Minimal |
| Party filter label | "By" | Neutral | Minimal |
| No changes empty state | "No changes found. Nothing to review." | Empty | Could show mascot (empty state = allowed) |
| Change summary (party) | "Counterparty changes" | Neutral | Crisp, efficient |
| Change summary (time) | "Changes since {date}" | Neutral | Crisp, efficient |
| Change summary (both) | "Counterparty changes since {date}" | Neutral | Combined |
| History dropdown entries | "Mar 15 — Delta review" / "Jan 4 — Full review" | Neutral | Date in mono, type as eyebrow badge |
| Historical banner | "Viewing review from {date}. Actions are read-only." | Caution | Direct, not alarming |
| Party classification heading | "Who made these changes?" | Guidance | Patient, clear |
| Party classification body | "We found tracked changes and comments from these people." | Guidance | |
| Party classification hint | "you can always do this later" | Guidance | Caveat font (onboarding = allowed) |
| Party toggle labels | "Counterparty" / "Your team" | Neutral | Pact dictionary: "Party" not "Side" |
| Auto-classified hint | "Part of your team" | Neutral | |
| PartyMap nudge | "Classify authors for better results" | Guidance | Gold banner, not blocking |
| Triage badge link | "View analysis →" | Neutral | Specific verb |
| Delta review loading | "Reviewing what changed..." | Neutral | Loading personality (>3s wait) |
| Delta review complete | "Done. {N} findings on recent changes." | Celebration | Warm, brief |
| Frozen applied badge | "Applied {date}" | Neutral | Past tense, no "successfully" |
| Frozen dismissed badge | "Dismissed {date}" | Neutral | |
| Frozen risk accepted | "Risk accepted {date}" | Neutral | |
| Missing w:date note | "Some changes don't have timestamps — they're included in this review." | Caution | Empathetic, clear |
| Large delta warning | "Lots of changes since {date}. Consider a full review for thorough coverage." | Caution | Not alarming, offers next step |

### Pact dictionary compliance

| Use | Don't use |
|---|---|
| "Review changes" | "Analyze delta" |
| "Finding" | "Issue" / "Alert" |
| "Counterparty" | "Other side" / "Opposing party" |
| "Your team" | "Internal" / "Your org" (in UI copy — `internal` is fine in code) |
| "Redline" | "Tracked change" |
| "Contract" | "Document" |

### Anti-pattern checklist

- [ ] No card-in-card (triage badge is inline, not a nested card)
- [ ] No gray shadows (all shadows use `rgba(120, 100, 80, a)`)
- [ ] No green tint backgrounds (`bg-primary/5` etc.)
- [ ] Max two text tiers per component (three in exceptional cases)
- [ ] No mascot in editor context (only in empty states)
- [ ] No Caveat except in onboarding step hint
- [ ] Coral only for risk meaning, not decoration
- [ ] Lavender only for AI elements
- [ ] No "successfully" in confirmations
- [ ] No exclamation marks in product UI
- [ ] Color never the only indicator — always paired with text or icon

---

## Performance Estimates

| Operation | Estimate |
|---|---|
| **Change summary computation** | <50ms (two COUNT queries + one SELECT) |
| **Delta annotation** | <10ms (string manipulation on existing markdown) |
| **Delta review (Batch API)** | 30–60s (same as full review — full doc in prompt) |
| **History listing** | <20ms (indexed query, small result set) |
| **Triage badge rendering** | <5ms (lookup map, no additional DB queries) |
| **Party auto-classification** | <5ms (in-memory string matching) |

**Note:** Delta reviews are NOT cheaper in terms of tokens — the full contract is still in the prompt. The value is in **focused output** (fewer findings to triage) and **attribution** (who changed what), not cost savings. Future optimization: if the contract is small enough, we could trim pre-baseline unchanged text to reduce input tokens, but this risks losing context for interaction effects.

---

## Migration Plan

### Phase 1: Data model (v2.5a) — ship independently

1. Run migration: add columns, swap unique index for non-unique.
2. All existing analyses default to `analysisType='full'`, `baselineDate=null`.
3. Existing code continues to work — the new columns are nullable/defaulted.
4. No frontend changes needed.

### Phase 2: Party detection + review intent (v2.5b)

1. Extend `ImportResult` with `authors[]`.
2. Build `party-detection.ts` with `autoClassifyAuthors()`.
3. Build `PartyClassificationStep` in onboarding.
4. Build `ReviewIntentStep` in onboarding ("Have you already reviewed this contract?").
5. Build `PATCH /party-map` route.
6. Add `reviewIntent` column to contracts table.
7. Wire both steps into upload flow.

### Phase 3: Delta review (v2.5c)

1. Extend `AnalysisRequest` with delta fields.
2. Build `annotateDeltaContext()` in extract.ts.
3. Build `computeChangeSummary()`.
4. Add delta instruction block to prompt.
5. Build `DeltaReviewTrigger` component.
6. Update analyze route to accept delta params.

### Phase 4: History UI (v2.5d)

1. Build `GET /history` and `GET /analyses/[id]` routes.
2. Build `AnalysisHistoryDropdown`.
3. Extend `useAiAnalysis` with history state.
4. Implement read-only mode for historical views.

### Phase 5: Right-side triage (v2.5e)

1. Add `linkedMarkId` to finding schema.
2. Build post-processor for finding-to-mark linking.
3. Extend `AnnotationCard` with triage badge.
4. Build `triageBadgeMap` in frontend.
