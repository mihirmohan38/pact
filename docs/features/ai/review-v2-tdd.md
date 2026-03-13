# TDD — AI Review v2: Fintech-Focused Guided Contract Review

**Feature:** Guided clause-by-clause review with fintech domain expertise, progressive loading, party awareness, and risk acceptance
**Status:** Designed, not started
**PRD:** `docs/features/ai/review-v2-prd.md`
**Depends on:** AI Contract Review v1.0 (complete)

---

## Technical Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Party detection | Two-tier: regex (~0ms) → Haiku quick scan fallback (~3-5s) | Regex handles common preambles instantly. Haiku fallback for generic terms or missing patterns. Fuzzy match against org name determines user's party. |
| Quick scan model | Claude Haiku on smart-extracted text | Fast (<3-5s), cheap (~$0.003). Extracts party names + contract type + risk + summary + red flags. Only fires if regex party detection fails. |
| Quick scan trigger | Fire-and-forget during import | Import response returns immediately (~1-2s). Quick scan runs in background. Dialog polls for result or shows "Analyzing..." banner. |
| Quick scan input | Smart extraction: first 1500 chars + party-pattern regex matches | Blind `slice(0, 3000)` misses parties in contracts with long definitions/TOC sections. Smart extraction captures party clauses even when they appear deep in the document. |
| Quick scan storage | Single `quick_scan` JSONB column on contracts table | Full `QuickScanResult` in one column — no reconstruction, no unsafe casts. Party names stay as separate text columns (`userPartyName`, `counterpartyName`) since they're used by non-AI code. |
| Quick scan rate limiting | In-memory throttle: max 10/min per org | Prevents Anthropic RPM exhaustion on bulk imports. Skip quick scan if exceeded (import still succeeds). Real rate limiting in Phase 7b with pg-boss. |
| Deep review architecture | Single Sonnet call (findings + missing + acceptable + obligations-as-highlights) | Context fragmentation from parallel calls causes duplication, inconsistency, and incoherent cross-references. One call = one coherent analysis. |
| Pre-signing trigger | Manual — user clicks "Run pre-signing checks" | Pre-signing is independent of the deep review. User triggers it when ready to verify execution readiness. Not auto-fired with AI Review. |
| Pre-signing model | Claude Haiku | 3 of 4 tasks (blank fields, missing exhibits, execution status) are pattern matching. Haiku handles them well. Time-to-first-alert: ~3-5s (vs ~10-15s with Sonnet). |
| Pre-signing in review schema | Removed from `contractReviewResultSchema` | Pre-signing gets its own feature type (`"pre_signing"`) and schema. Review schema shrinks. |
| Prompt focus | Fintech-specific (payments, wealth, crypto, BaaS) — full prompt, all verticals | Initial target market. Generic MSA coverage retained as baseline, fintech layers added. All verticals shipped in v2; conditional inclusion deferred to future optimization. |
| Obligations | Highlighted within findings, not separate extraction | Full obligation extraction (F6 schema) is a future feature. For v2, notable obligations are called out in finding rationale text. |
| Exposure summary | Part of executive summary text | Not a separate structured section. The prompt instructs Claude to include a liability exposure paragraph aggregating caps, carve-outs, indemnity, and insurance gaps. |
| Party storage | `userPartyName` + `counterpartyName` on contracts table | Contract-level metadata, not per-analysis. Used by AI prompts, UI framing, future memory engine. |
| Walkthrough order | Merge findings + acceptable + alerts, sort by `anchorId` numeric index | Document-order mapping. `¶1` < `¶2` < `¶13`. Anchors are sequential from extraction. |
| Finding actions schema | Migrate from `string` to `{ action, note? }` object | Backward compatible (batch SQL migration transforms old values). Supports accept risk notes. |
| Finding actions keying | Composite key: `{source}:{anchorId}` (e.g., `"review:¶7"`) | Prevents anchor collision when a pre-signing alert and review finding reference the same paragraph. Batch SQL migration transforms v1 keys. |
| Progressive rendering | Two separate fetch calls from frontend | Frontend fires `fetch(pre_signing)` and `fetch(review)` independently. No SSE needed. Pre-signing arrives in ~3-5s; review in ~25-40s. Each renders as it completes. |
| Margin indicators | ProseMirror `Decoration.widget` in left gutter | Participates in editor layout, scrolls naturally, no DOM overlay hacks. Cheap to compute from anchor map. |
| Margin indicator persistence | Stored in React state, derived from `reviewResult` + `findingActions` | Not in Yjs (would pollute collab state). Recomputed on mount from cached analysis. |
| Two-level disclosure | CSS height transition + internal state | Same pattern as existing `FindingSeverityGroup`. No new dependencies. |
| Sticky summary header | `position: sticky; top: 0; z-index: 10` within scroll container | Standard CSS sticky — no JS scroll listener needed. Panel already has `overflow-y-auto`. |
| Filter toggle state | Component-local `useState` (not persisted) | Resets to "show all" on each panel open. Not worth persisting — users re-orient each session. |
| Prompt caching | Static fintech system prompt prefix enables Anthropic auto-caching | System prompt is identical across repeat analyses of the same feature type → ~90% input token savings on subsequent contracts. Note: deep review and pre-signing have different system prompts — no cross-feature caching. |

---

## Architecture

### Party Detection + Quick Scan on Upload Flow

```
Upload .docx → NewContractDialog
    │
    ▼
POST /api/contracts/[id]/import  (existing)
    │ 1. DocxImporter.import(buffer) → Tiptap JSON
    │ 2. Extract first ~1000 chars plain text
    │ 3. Regex for preamble party patterns:
    │    - between\s+(.+?)\s*\(.*?\)\s*and\s+(.+?)
    │    - by and between\s+(.+?)\s*and\s+(.+?)
    │    - PARTIES: section parsing
    │ 4. Fuzzy match extracted names against organization.name
    │
    ├── REGEX SUCCEEDED (found real party names):
    │   │ Return import response immediately (~1-2s):
    │   │   { ...existingFields, detectedParties: { user, counterparty } }
    │   │
    │   │ FIRE-AND-FORGET: Haiku quick scan for metadata only
    │   │   → contract type, risk level, executive summary, red flags
    │   │   → stored on contract row (quick_scan JSONB)
    │   │   → failure is non-blocking (import already succeeded)
    │   ▼
    │   Client: Show party confirmation card immediately
    │   │ "You are: Wise Payments Ltd" / "Counterparty: BlackRock"
    │   │ [⇄ Swap] button + editable fields
    │   │ [Confirm & Open →]
    │
    └── REGEX FAILED (no match or generic terms like "Client"):
        │ Return import response immediately (~1-2s):
        │   { ...existingFields, detectedParties: null }
        │
        │ FIRE-AND-FORGET: Haiku quick scan (full — includes party extraction)
        │   → parties + contract type + risk + summary + red flags
        │   → stored on contract row
        ▼
        Client: Show "Analyzing contract..." banner
        │ Poll GET /api/contracts/[id] for quick scan data
        │ When quick scan completes (~3-5s):
        │   → banner transitions to party confirmation card
        │   → pre-selected via suggestedUserPartyIndex + server-side fuzzy verify
    │
    ▼
PATCH /api/contracts/[id]  (existing route, new fields)
    │ Body: { userPartyName, counterpartyName }
    ▼
contracts table updated → navigate to editor
```

### Deep Review Flow

```
User opens AI Review tab → clicks "Run deep analysis"
    │
    ▼
Frontend: Check for cached quick scan → render summary header immediately
    │
    ▼
POST /api/contracts/[id]/ai/analyze  { features: ["review"] }
    │
    ▼
Route handler:
    │ 1. resolveContractAccess() — auth + party
    │ 2. Fetch Yjs binary → Tiptap JSON
    │ 3. Fetch redlines + comments (party visibility filter)
    │ 4. extractForAi(tiptapJson, context) → markdown + anchorMap
    │ 5. buildReviewPrompt(markdown, metadata, partyNames)
    │    → Fintech-focused system prompt + contract
    │ 6. Claude API → structured output → Zod validation
    │ 7. Cache result as feature="review"
    │ Returns: ContractReviewResult (no preSigningAlerts)
    │
    └── ~25-40s
    │
    ▼
Frontend: Findings + acceptable populate walkthrough
    │ Merge into unified WalkthroughItem[] sorted by anchor
    ▼
Full walkthrough rendered, margin indicators computed
```

### Pre-Signing Checks Flow (Manual Trigger)

```
User clicks "Run pre-signing checks" button in AI Review panel
    │
    ▼
POST /api/contracts/[id]/ai/analyze  { features: ["pre_signing"] }
    │
    ▼
Route handler:
    │ 1. Same auth + extraction (reuses cached extraction if available)
    │ 2. buildPreSigningPrompt(markdown, metadata)
    │    → Focused prompt: blank fields, missing exhibits, execution, consistency
    │ 3. Claude Haiku → structured output → Zod validation
    │ 4. Cache result as feature="pre_signing"
    │ Returns: PreSigningResult
    │
    └── ~3-5s (Haiku)
    │
    ▼
Frontend: Pre-signing alerts merge into walkthrough at document positions
    │ Existing findings/acceptable rows shift to accommodate
```

### Progressive Rendering — Completion Sequences

The frontend fires review and pre-signing as independent requests (if both triggered). Six possible completion sequences:

| Sequence | What happens | Final state |
|---|---|---|
| 1. Pre-signing first, review second | Alerts render → findings slot in later | Complete (both) |
| 2. Review first, pre-signing second | Findings render → alerts slot in later | Complete (both) |
| 3. Both complete simultaneously | Both render together | Complete (both) |
| 4. Pre-signing fails, review succeeds | Walkthrough shows findings only. Error toast for pre-signing with retry | Complete (review only) |
| 5. Review fails, pre-signing succeeds | Alerts visible. Error state with retry CTA for review | Partial (pre-signing only) |
| 6. Both fail | Error state with retry CTA | Error |

Each sequence has explicit state transitions tested (see Testing Strategy).

### Walkthrough Rendering Flow

```
Cached or fresh AI review result + pre-signing result
    │
    ▼
Merge findings + acceptable + preSigningAlerts
    │ Sort by anchorId numeric index (¶1, ¶2, ..., ¶N)
    │ Interleave: acceptable rows, finding cards, alert rows
    ▼
Apply findingActions filter
    │ dismissed → remove from list
    │ applied → show muted with "Applied" badge
    │ accepted_risk → show muted with "Accepted" badge + optional note
    ▼
Apply "Show OK clauses" toggle
    │ If off: filter out acceptable rows
    ▼
Render walkthrough list
    │ Sticky summary header (contract type, risk, issues remaining, party names)
    │ Clause rows (three visual tiers)
    ▼
Compute margin decorations
    │ For each anchorId → resolve to editor position
    │ Create Decoration.widget at paragraph start
    │ Color based on clause state (acceptable/finding/resolved)
```

---

## Data Model Changes

### 1. Contracts Table — Party + Quick Scan Fields

Add columns to `packages/db/src/schema/contracts.ts`:

```typescript
// Party names (from regex detection, quick scan, or manual entry)
userPartyName: text("user_party_name"),       // "Wise Payments Ltd"
counterpartyName: text("counterparty_name"),  // "BlackRock Fund Advisors"

// Quick scan result (single JSONB — full QuickScanResult object)
quickScan: jsonb("quick_scan"),               // QuickScanResult | null
```

**Migration:**

```sql
ALTER TABLE contracts ADD COLUMN user_party_name TEXT DEFAULT NULL;
ALTER TABLE contracts ADD COLUMN counterparty_name TEXT DEFAULT NULL;
ALTER TABLE contracts ADD COLUMN quick_scan JSONB DEFAULT NULL;
```

No backfill. Existing contracts get quick scan on next upload or manual trigger.

**Why single JSONB (not 3 separate columns)?** The quick scan result is always read and written as a unit. Separate columns require reconstruction with unsafe `as` casts and lose data (the `parties` array with defined terms). One JSONB column → `quickScanResultSchema.parse(contract.quickScan)` — one line, fully typed, Zod-validated.

**Why on the contracts table (not just ai_analyses)?** Party names are contract-level identity — used by AI prompts, UI chrome, future memory engine. Quick scan data is read on every contract page load for the editor chrome badge. A separate DB query is wasteful. Quick scan doesn't need the full cache machinery (no docVersion, no staleness, no party scoping).

### 2. New Feature Type: pre_signing

Add `"pre_signing"` to `AI_FEATURE_TYPES` in `packages/db/src/schema/contract-ai-analyses.ts`:

```typescript
export const AI_FEATURE_TYPES = [
  "triage",
  "risk",
  "one_sided",
  "missing",
  "translation",
  "obligations",
  "contradictions",
  "review",
  "pre_signing",  // NEW: separated from review
] as const;
```

### 3. Review Result Schema — Remove Pre-Signing

Update `contractReviewResultSchema` to exclude pre-signing alerts (they come from the separate call):

```typescript
export const contractReviewResultSchema = z.object({
  contractType: z.string(),
  overallRisk: z.enum(["high", "medium", "low"]),
  executiveSummary: z.string(),  // Now includes exposure paragraph
  findings: z.array(reviewFindingSchema),
  acceptable: z.array(reviewAcceptableSchema),
  // preSigningAlerts REMOVED — separate feature now
});
```

### 4. New Schema: Pre-Signing Result

```typescript
export const preSigningResultSchema = z.object({
  alerts: z.array(z.object({
    anchorId: z.string().nullable(),
    alertType: z.enum(["blank_field", "missing_exhibit", "executed", "consistency"]),
    description: z.string(),
  })),
});
export type PreSigningResult = z.infer<typeof preSigningResultSchema>;
```

### 5. New Schema: Quick Scan Result

```typescript
export const quickScanResultSchema = z.object({
  parties: z.array(z.object({
    name: z.string(),
    definedTerm: z.string(),  // e.g., "Client", "Provider"
  })).max(4),
  suggestedUserPartyIndex: z.number().nullable(),  // index into parties[], fuzzy-matched against org name
  contractType: z.string(),
  overallRisk: z.enum(["high", "medium", "low"]),
  executiveSummary: z.array(z.string()).min(1).max(5),
  topRedFlags: z.array(z.string()).max(3),
});
export type QuickScanResult = z.infer<typeof quickScanResultSchema>;
```

**`suggestedUserPartyIndex`:** Claude emits this based on the org name in the prompt. Server-side fuzzy match against `organization.name` verifies/overrides Claude's suggestion. Belt and suspenders — Claude handles context-dependent matches (e.g., "Wise" matching "The Service Provider"), fuzzy match handles deterministic cases.

### 6. Finding Actions Schema — Composite Keys + Accept Risk + Notes

```json
{
  "review:¶13": { "action": "dismissed" },
  "review:¶15": { "action": "applied" },
  "review:¶7":  { "action": "accepted_risk", "note": "Already negotiated in side letter" },
  "pre_signing:¶22": { "action": "accepted_risk" }
}
```

**Composite key format:** `{source}:{anchorId}` — prevents collision when a pre-signing alert and a review finding reference the same paragraph (e.g., ¶7 has both a blank field alert and a one-sided liability finding).

**Batch SQL migration (v1 → v2):**

Transforms existing `findingActions` JSONB in the database:
- Old keys `"¶7"` → new keys `"review:¶7"` (all v1 actions were review)
- Old string values `"dismissed"` → new object values `{ "action": "dismissed" }`

```sql
-- Migration: transform findingActions keys and values
UPDATE contract_ai_analyses
SET finding_actions = (
  SELECT jsonb_object_agg(
    'review:' || key,
    CASE
      WHEN jsonb_typeof(value) = 'string' THEN jsonb_build_object('action', value)
      ELSE value
    END
  )
  FROM jsonb_each(finding_actions)
)
WHERE finding_actions IS NOT NULL
  AND finding_actions != '{}'::jsonb;
```

**Runtime normalizer (defensive — handles any rows missed by migration):**

```typescript
function normalizeFindingActions(
  actions: Record<string, unknown>
): Record<string, { action: string; note?: string }> {
  const result: Record<string, { action: string; note?: string }> = {};
  for (const [key, value] of Object.entries(actions)) {
    const normalizedKey = key.startsWith("review:") || key.startsWith("pre_signing:")
      ? key
      : `review:${key}`;
    const normalizedValue = typeof value === "string" ? { action: value } : value as { action: string; note?: string };
    result[normalizedKey] = normalizedValue;
  }
  return result;
}
```

### 7. Walkthrough Item Type

```typescript
type WalkthroughItem =
  | { type: "acceptable"; anchorId: string; clause: string; summary: string }
  | { type: "finding"; anchorId: string; finding: ReviewFinding; action?: FindingAction }
  | { type: "alert"; anchorId: string | null; alert: PreSigningAlert };

function anchorSortKey(anchorId: string | null): number {
  if (!anchorId) return Infinity;
  const match = anchorId.match(/¶(\d+)/);
  return match ? parseInt(match[1], 10) : Infinity;
}
```

---

## Prompt Changes

### New Prompt: Quick Scan

**File:** `apps/web/lib/ai/prompts/quick-scan.ts`

```typescript
interface QuickScanPromptInput {
  text: string;       // Smart-extracted text (first 1500 chars + party-pattern matches)
  orgName: string;    // User's org name for matching
}
```

**Smart text extraction** (server-side, in import route):

```typescript
function extractQuickScanInput(plainText: string): string {
  // 1. Always include first ~1500 chars (catches most party clauses)
  const opening = plainText.slice(0, 1500);

  // 2. Scan full text for party identification patterns
  const partyPatterns = [
    /between\s+.{5,100}\s+and\s+.{5,100}/gi,
    /by and between\s+.{5,100}/gi,
    /parties?\s*:/gi,
    /this agreement is entered into/gi,
  ];
  const extracts: string[] = [];
  for (const pattern of partyPatterns) {
    let match;
    while ((match = pattern.exec(plainText)) !== null) {
      if (match.index > 1500) {  // Only add if beyond the opening
        const start = Math.max(0, match.index - 100);
        const end = Math.min(plainText.length, match.index + match[0].length + 100);
        extracts.push(plainText.slice(start, end));
      }
    }
  }

  // 3. Combine, deduplicate, cap at ~3000 chars
  return [opening, ...extracts].join("\n---\n").slice(0, 3000);
}
```

**System prompt (~200 tokens):**

```
You are a contract analysis assistant. Given the opening of a contract document,
extract the key metadata. Be concise and precise.

Respond with JSON matching the provided schema. No markdown, no commentary.
```

**User message:**

```
<contract_opening>
{text}
</contract_opening>

<context>
The uploading organization's name is: {orgName}
</context>

Extract: the two main contracting parties (with their defined terms),
contract type, overall risk level (high/medium/low), a 3-5 bullet executive
summary, and up to 3 critical red flag headlines (one line each, no suggested
language). If a party name closely matches the organization name, note which
index (0 or 1) in suggestedUserPartyIndex.
```

**Model:** `claude-haiku-4-5-20251001`
**Max tokens:** 1024
**Structured output:** Yes (quickScanResultSchema — includes `suggestedUserPartyIndex`)

**Server-side verification:** After Claude responds, fuzzy-match `orgName` against `result.parties[].name`. If Claude's `suggestedUserPartyIndex` disagrees with the fuzzy match, the server-side match wins (deterministic).

### New Prompt: Pre-Signing Checks

**File:** `apps/web/lib/ai/prompts/pre-signing.ts`

```typescript
interface PreSigningPromptInput {
  markdown: string;  // Full ¶-anchored contract markdown
  metadata: { wordCount: number; clauseCount: number };
}
```

**System prompt (~400 tokens):**

```
You are a contract pre-signing checklist specialist. Your task is to inspect a
contract document for factual issues that must be resolved before execution.
This is NOT legal analysis — it is document inspection.

The contract has paragraph anchors ([¶1], [¶2], etc.). Reference these in output.

Check for:

1. **Blank fields**: Placeholders like "$___", "TBD", "[amount]", "[date]",
   "____", "[Party Name]". Any field clearly meant to be filled in but left empty.

2. **Missing exhibits**: Schedules, exhibits, appendices, or attachments
   referenced in the body ("as set forth in Exhibit A", "per Schedule 1") but
   not included in the document.

3. **Execution status**: Signs the document has already been signed or executed
   (signature lines filled, dates in signature blocks, "EXECUTED" watermarks,
   countersigned references).

4. **Internal consistency**: Definition mismatches (term defined one way, used
   differently elsewhere), cross-reference errors (referencing wrong section
   numbers), section numbering gaps or duplicates.

Respond with JSON matching the provided schema. No markdown, no commentary.
```

**Model:** `claude-haiku-4-5-20251001`
**Max tokens:** 4096
**Structured output:** Yes (preSigningResultSchema)

**Why Haiku, not Sonnet?** 3 of 4 tasks (blank fields, missing exhibits, execution status) are pattern matching — Haiku handles them well. Internal consistency is the hardest task, but even Haiku can spot definition mismatches. Time-to-first-alert drops from ~10-15s (Sonnet) to ~3-5s (Haiku). Cost drops ~10x.

### Rewritten Prompt: Fintech Review

**File:** `apps/web/lib/ai/prompts/review.ts` (full rewrite)

The system prompt expands from ~1548 tokens (v1 MSA-only) to ~3000-3500 tokens (fintech-focused). Structure:

```
1. Role definition (fintech contract review specialist)

2. Core risk areas (retained from v1, enhanced)
   - Liability & Indemnification (with exposure aggregation instruction)
   - IP & Work Product
   - Services & Deliverables
   - Commercial Terms (EXPANDED — fee structures, settlement, reserves, FX, float)
   - Termination & Exit
   - Operational (confidentiality, assignment, insurance, subcontracting, force majeure)
   - SLAs (NEW — contractual baselines, measurement, service credits, remedy adequacy)

3. Fintech regulatory & compliance (NEW)
   - AML/KYC obligations and compliance burden allocation
   - Regulatory reporting (filings, cadence, cost)
   - Regulatory change management (who bears cost/risk of regulatory changes)
   - Data residency & cross-border transfers (FATCA/CRS, Travel Rule)
   - Licensing requirements (dependencies, notification of changes)
   - Audit rights (bilateral — your rights + regulator/counterparty rights over you)
   - Business continuity & DR (testing, RPO/RTO, geographic redundancy)
   - Incident response (breach notification, key compromise, remediation)
   - Record retention (scope, duration, format, cost)
   - Insurance (E&O, cyber, crime/fidelity — with note that crypto coverage is limited)

4. Fintech vertical: Payments (NEW)
   - Settlement timing, netting, chargeback/dispute handling
   - Scheme compliance (Visa/MC), PCI-DSS
   - Fraud monitoring, refund processing, error resolution (Reg E)
   - Transaction limits, interchange reconciliation

5. Fintech vertical: Sponsor Bank / BaaS (NEW)
   - Program management obligations, regulatory oversight rights
   - Suspicious activity escalation, licensing dependency
   - Customer complaint handling

6. Fintech vertical: Wealth / Prime Brokerage (NEW)
   - Margin maintenance, collateral, client money segregation
   - Portfolio reporting, best execution, trade settlement
   - Corporate actions, tax reporting, regulatory capital

7. Fintech vertical: Digital Assets / Crypto (NEW)
   - Custody & segregation, key management, on-chain compliance
   - Proof of reserves, fork/airdrop handling, staking
   - Smart contract audit, state licensing, cold/hot ratios
   - Key compromise incident response

8. Obligation highlighting instruction (NEW)
   "When a clause creates an obligation that is unusual, onerous, or has a tight
    deadline, call it out in the finding's rationale. Include the obligation type,
    responsible party, deadline, and consequence of non-compliance. Standard
    obligations should be noted in acceptable clause summaries."

9. Exposure summary instruction (NEW)
   "The executiveSummary MUST include a liability exposure paragraph that
    aggregates: direct liability cap, uncapped carve-outs (list them), indemnity
    obligations (especially if separately capped or uncapped), insurance
    requirements vs coverage gaps. End with a plain-English worst-case sentence."

10. Negotiability scale (condensed from v1)

11. Output schema (JSON specification — same structure minus preSigningAlerts)

12. Pre-output checks (same as v1)
```

**Token budget considerations:**

- v1 system prompt: ~1548 tokens
- v2 system prompt: ~3000-3500 tokens (2x increase)
- Still well within Anthropic prompt caching sweet spot (>1024 tokens)
- The fintech sections are conditionally relevant — Claude skips sections that don't apply to the contract type. Token cost is in the prompt, not the output.

**Prompt caching benefit:** The system prompt is 100% static (no per-contract content). Anthropic auto-caches after first use. Repeat analyses of different contracts benefit from the cached system prompt (~90% input token savings). Note: deep review and pre-signing use different system prompts — no cross-feature caching.

**User message structure (unchanged from v1):**

```
<contract>
{¶-anchored markdown}
</contract>

<context>
You are reviewing on behalf of: {partyNames.user}
The counterparty is: {partyNames.counterparty}
Contract type: {contractType}
Document statistics: {wordCount} words, {clauseCount} clauses, ...
</context>

Analyze this contract thoroughly from {partyNames.user}'s perspective.
Frame all findings using party names, not generic terms. Include a liability
exposure paragraph in the executive summary.
```

---

## API Changes

### Modified Route: Import (Regex Party Detection + Fire-and-Forget Quick Scan)

`POST /api/contracts/[contractId]/import`

After successful DocxImporter parse, the import route does two things:

1. **Regex party detection (synchronous, ~0ms)** — included in response
2. **Quick scan (fire-and-forget, ~3-5s)** — runs in background, only if regex fails or finds generic terms

```typescript
// In import route handler, after DocxImporter.import():
const plainText = extractPlainText(tiptapJson);
const org = await db.query.organization.findFirst({
  where: eq(organization.id, contract.orgId),
});

// 1. Regex party detection (instant)
const detectedParties = detectPartiesFromPreamble(
  plainText.slice(0, 1000),
  org?.name ?? ""
);

// 2. Fire-and-forget quick scan (background)
const regexFoundRealNames = detectedParties !== null
  && !isGenericPartyName(detectedParties.user)
  && !isGenericPartyName(detectedParties.counterparty);

// Rate limiting: in-memory throttle (max 10/min per org)
if (!quickScanThrottle.isExceeded(contract.orgId)) {
  void runQuickScanAndStore(contractId, plainText, org?.name ?? "", regexFoundRealNames)
    .catch((err) => log.warn("Quick scan failed — non-blocking", { err }));
}

// Return immediately (~1-2s) — no waiting for quick scan
return NextResponse.json({
  json: tiptapJson,
  metadata,
  commentCount,
  redlineCount,
  docDefaultFont,
  pageSetup,
  detectedParties,  // NEW: null if regex failed
});

// Background function:
async function runQuickScanAndStore(
  contractId: string,
  plainText: string,
  orgName: string,
  regexFoundRealNames: boolean
) {
  const smartText = extractQuickScanInput(plainText);
  const quickScan = await runQuickScan(smartText, orgName);

  // Verify/override suggestedUserPartyIndex with fuzzy match
  const verifiedIndex = fuzzyMatchOrgName(orgName, quickScan.parties);
  if (verifiedIndex !== null) {
    quickScan.suggestedUserPartyIndex = verifiedIndex;
  }

  // Store on contract row
  await db.update(contracts).set({
    quickScan: quickScan,
    contractType: quickScan.contractType,
    // Only set party names if regex didn't already find real names
    ...(regexFoundRealNames ? {} : {
      // Party names set by PATCH when user confirms — not here
    }),
  }).where(eq(contracts.id, contractId));
}
```

**Latency impact:** Zero — import response returns in ~1-2s (same as v1). Quick scan runs in background.

**Fallback:** If quick scan fails (API error, timeout, rate limited), import succeeds without it. Quick scan data is populated on next AI review trigger.

### New Route: Quick Scan (Standalone)

`POST /api/contracts/[contractId]/quick-scan`

For blank contracts or retry after failed upload scan:

```typescript
// Request
{ text: string; orgName: string }

// Response
{
  result: QuickScanResult;  // includes suggestedUserPartyIndex
}
```

Auth: `resolveContractAccess()` — editors/owners only.

### Modified Route: AI Analyze

`POST /api/contracts/[contractId]/ai/analyze`

**Key changes:**

1. Accepts `"pre_signing"` as a new feature type
2. Frontend fires separate requests for `"review"` and `"pre_signing"` (not bundled) — each request returns independently for progressive rendering
3. Injects party names + quick scan data into review prompt
4. Returns results per feature, keyed by feature type

```typescript
// Request (review)
{ features: ["review"] }

// Request (pre-signing — separate call, manually triggered)
{ features: ["pre_signing"] }

// Response (same shape for both)
{
  docVersion: string;
  results: [
    { feature: "review"; result: ContractReviewResult },
  ];
  anchorMap: AnchorMap;
  errors: Array<{ feature: string; error: string }>;
}
```

5. Finding actions use composite keys (`review:¶7`, `pre_signing:¶7`) — no collision between features

### Modified Route: Update Contract

`PATCH /api/contracts/[contractId]`

Add new fields to update schema:

```typescript
const UpdateContractSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  contractType: z.string().max(100).optional(),
  userPartyName: z.string().max(200).optional(),
  counterpartyName: z.string().max(200).optional(),
});
```

### Modified Route: PATCH Finding Actions

`PATCH /api/contracts/[contractId]/ai/findings`

Update validation:

```typescript
// Request body — keys are composite: "review:¶7" or "pre_signing:¶7"
{
  analysisId: string;
  actions: Record<string, {
    action: "dismissed" | "applied" | "accepted_risk";
    note?: string;
  }>
}
```

---

## Pipeline Changes

### Config

Add to `apps/web/lib/ai/config.ts`:

```typescript
export const AI_MODELS = {
  // ... existing
  quick_scan: "claude-haiku-4-5-20251001",
  pre_signing: "claude-haiku-4-5-20251001",  // Pattern matching tasks, Haiku is sufficient
};

export const AI_MAX_TOKENS = {
  // ... existing
  quick_scan: 1024,
  pre_signing: 4096,
  review: 16384,  // unchanged
};
```

### Pipeline Router

Add cases in `getPrompt()`:

```typescript
case "quick_scan":
  return buildQuickScanPrompt({ text: request.text, orgName: request.orgName });
case "pre_signing":
  return buildPreSigningPrompt({ markdown: request.markdown, metadata: request.metadata });
case "review":
  return buildReviewPrompt({
    markdown: request.markdown,
    metadata: request.metadata,
    callerParty: request.callerParty,
    partyNames: request.partyNames,  // Now always populated from quick scan
  });
```

### Structured Output Schemas

Add to `aiJsonSchemas` and `aiStructuredOutputTransforms`:

```typescript
export const aiJsonSchemas = {
  // ... existing
  quick_scan: z.toJSONSchema(quickScanResultSchema),
  pre_signing: z.toJSONSchema(preSigningResultSchema),
  review: z.toJSONSchema(flatContractReviewResultSchema),  // Updated: no preSigningAlerts
};
```

---

## Frontend Changes

### Component Architecture

```
AnnotationsPanel (existing — tab switcher)
└── AIReviewPanel (REWRITE)
    ├── WalkthroughHeader (NEW — sticky summary)
    │   ├── Contract type + risk badge + party names
    │   ├── Issues remaining counter
    │   ├── Executive summary (collapsible)
    │   │   ├── Quick scan bullets (instant, from cache)
    │   │   └── Deep review summary (replaces quick scan when available)
    │   ├── Stale banner (if applicable)
    │   └── Filter toggle ("Show OK clauses")
    │
    ├── RedFlagPreview (NEW — shown during deep review loading)
    │   └── Quick scan top 3 red flags as preview cards
    │
    ├── WalkthroughList (NEW — document-order clause list)
    │   ├── AcceptableClauseRow (NEW — compact green row)
    │   ├── ReviewFindingCard (REWRITE — two-level disclosure)
    │   │   ├── Level 1: rationale + current/suggested + actions
    │   │   └── Level 2: market standard + negotiability + fallback
    │   └── PreSigningAlertRow (NEW — inline warning row)
    │
    └── WalkthroughFooter (existing disclaimer, moved)

ContractEditor (existing)
├── Editor chrome bar: contract type + parties + risk badge (from quick scan)
└── AiMarginDecorations (NEW — Tiptap decoration plugin)
    └── Renders colored dots/checks in editor left gutter

NewContractDialog (existing)
└── PartyConfirmationStep (ENHANCED — shows contract type + risk from quick scan)
```

### Progressive Loading States

The AI Review panel has four states:

```typescript
type AIReviewState =
  | { phase: "idle" }                              // No analysis run yet
  | { phase: "quick_scan_only"; quickScan: QuickScanResult }  // Upload done, deep review not started
  | { phase: "loading"; quickScan: QuickScanResult | null }   // Deep review in progress
  | { phase: "complete"; reviewResult: ContractReviewResult;
      preSigningResult: PreSigningResult | null;
      quickScan: QuickScanResult | null };          // All done
```

**Idle → Quick scan only:** Happens on upload. Summary header renders from quick scan cache. Red flag preview cards shown. CTA: "Run deep analysis".

**Quick scan only → Loading:** Deep review fires (single fetch). Summary header stays. Loading indicator replaces CTA.

**Loading → Complete:** Review call completes. Quick scan summary replaced by deep review executive summary. Findings + acceptable populate walkthrough. Progress counter appears. Red flag previews removed (replaced by real findings).

Pre-signing results merge into the `complete` phase when the user manually triggers them — `preSigningResult` transitions from `null` to populated. The walkthrough re-renders with alert rows inserted at document positions.

### Deleted/Replaced Components

| Component | Fate |
|---|---|
| `FindingSeverityGroup` | **Deleted** — replaced by document-order `WalkthroughList` |
| `AIReviewSummaryBar` | **Replaced** by `WalkthroughHeader` (sticky, with counter + toggle) |

### New Component: WalkthroughHeader

```typescript
interface WalkthroughHeaderProps {
  state: AIReviewState;                         // Contains quickScan, reviewResult, preSigningResult
  partyNames: { user: string; counterparty: string } | null;
  issuesRemaining: number;
  isStale: boolean;
  onReanalyze: () => void;
  onRunPreSigning: () => void;                  // Manual pre-signing trigger
}
```

The header derives `isLoading` from `state.phase === "loading"` and owns the "Show OK clauses" toggle state internally (component-local `useState`).

**Layout (quick scan loaded, deep review in progress):**

```
┌─────────────────────────────────────────────┐  ← sticky top
│  Prime Brokerage Agreement     Medium risk   │
│  Wise ↔ BlackRock                            │
│                                              │
│  ▾ • Uncapped liability for IP infringement  │
│    • Unilateral indemnification              │
│    • No DR/BCP requirements                  │
│                                              │
│  Running deep analysis...  ████████░░ 60%    │
├─────────────────────────────────────────────┤
```

**Layout (deep review complete):**

```
┌─────────────────────────────────────────────┐  ← sticky top
│  Prime Brokerage Agreement     Medium risk   │
│  Wise ↔ BlackRock                            │
│  5 issues remaining                          │
│                                              │
│  ▾ This agreement contains several clauses   │
│    that favor BlackRock... [full summary]    │
│                                              │
│  ☐ Show OK clauses    [Run pre-signing ▶]   │
├─────────────────────────────────────────────┤
```

### Other Components

All existing component designs (AcceptableClauseRow, ReviewFindingCard, PreSigningAlertRow, PartyConfirmationStep, AiMarginDecorations) remain as specified in the original TDD. No changes needed — they consume the same data shapes.

### Hook Changes: useAiAnalysis

```typescript
// State
const [preSigningResult, setPreSigningResult] = useState<PreSigningResult | null>(null);
const [aiReviewState, setAiReviewState] = useState<AIReviewState>({ phase: "idle" });

// Load quick scan from contract on mount (single JSONB column, Zod-validated)
useEffect(() => {
  if (contract.quickScan) {
    const parsed = quickScanResultSchema.safeParse(contract.quickScan);
    if (parsed.success) {
      setAiReviewState({ phase: "quick_scan_only", quickScan: parsed.data });
    }
  }
}, [contract]);

// Trigger deep review (separate fetch for progressive rendering)
async function analyzeDeep() {
  const quickScan = aiReviewState.phase === "quick_scan_only" ? aiReviewState.quickScan : null;
  setAiReviewState({ phase: "loading", quickScan });
  const response = await fetch(`/api/contracts/${contractId}/ai/analyze`, {
    method: "POST",
    body: JSON.stringify({ features: ["review"] }),
  });
  // Handle results → transition to "complete" phase
}

// Trigger pre-signing (separate manual action)
async function analyzePreSigning() {
  const response = await fetch(`/api/contracts/${contractId}/ai/analyze`, {
    method: "POST",
    body: JSON.stringify({ features: ["pre_signing"] }),
  });
  const data = await response.json();
  setPreSigningResult(data.results[0]?.result ?? null);
}

// Walkthrough items merge review findings + pre-signing alerts
// Finding actions use composite keys: "review:¶7", "pre_signing:¶7"
const walkthroughItems = useMemo((): WalkthroughItem[] => {
  const items: WalkthroughItem[] = [];

  if (aiReviewState.phase === "complete") {
    const { reviewResult } = aiReviewState;
    items.push(
      ...reviewResult.acceptable.map((a) => ({
        type: "acceptable" as const, anchorId: a.anchorId, clause: a.clause, summary: a.summary,
      })),
      ...reviewResult.findings
        .filter((f) => findingActions[`review:${f.anchorId}`]?.action !== "dismissed")
        .map((f) => ({
          type: "finding" as const, anchorId: f.anchorId, finding: f,
          action: findingActions[`review:${f.anchorId}`],
        })),
    );
  }

  if (preSigningResult) {
    items.push(
      ...preSigningResult.alerts.map((a) => ({
        type: "alert" as const, anchorId: a.anchorId, alert: a,
      })),
    );
  }

  return items.sort((a, b) => anchorSortKey(a.anchorId) - anchorSortKey(b.anchorId));
}, [aiReviewState, preSigningResult, findingActions]);
```

---

## Testing Strategy

### Layer 1: Unit Tests

**Regex party detection:**
- Extracts parties from "between X and Y" preambles
- Handles "by and between" variant
- Handles "PARTIES:" section format
- Fuzzy match against org name: exact, substring, case-insensitive, no match
- Returns null for generic terms: "Client", "Service Provider", "the Company"
- Edge cases: no preamble pattern, party names with parenthetical defined terms

**Smart text extraction:**
- First 1500 chars always included
- Party pattern matches beyond 1500 chars captured with 100-char context
- Total output capped at 3000 chars
- Deduplication: overlapping matches don't produce duplicate text

**Quick scan:**
- Haiku prompt produces valid JSON with party names, type, risk, summary, red flags
- `suggestedUserPartyIndex` included and validated
- Server-side fuzzy verify: Claude's suggestion overridden when disagrees with deterministic match
- Org name matching: exact match, substring match, case-insensitive, no match
- Edge cases: one party only, three+ parties, no parties found
- Contract type detection: MSA, NDA, Prime Brokerage, Payments Agreement, etc.
- Generic party names: "Client"/"Provider" passed through (user edits in confirmation card)

**Pre-signing prompt:**
- Produces valid PreSigningResult with alerts
- Detects blank fields ($__, TBD, [amount])
- Detects missing exhibits (referenced but not present)
- Detects execution indicators
- Finds internal consistency issues

**Fintech prompt coverage (schema tests):**
- Review result validates with fintech-specific findings
- Obligation highlights appear in finding rationale text
- Exposure paragraph present in executiveSummary
- Party names used in findings (not generic terms)
- preSigningAlerts NOT present in review result (separated)

**Walkthrough item merging:**
- Findings + acceptable + alerts sorted by anchor index
- Pre-signing alerts merge correctly with review findings
- Dismissed findings excluded from list (respects composite key)
- Applied/accepted findings included with action data
- Alerts without anchors (null) sorted to end
- Empty results: no findings, no acceptable, no alerts
- Partial results: pre-signing complete, review still loading

**Finding actions (composite keys):**
- v1 format `{ "¶7": "dismissed" }` normalizes to `{ "review:¶7": { action: "dismissed" } }`
- v2 format passes through unchanged
- Mixed format (shouldn't happen but defensive) normalizes both
- Empty object → empty object
- Composite keys prevent collision: `review:¶7` and `pre_signing:¶7` coexist
- Re-running pre-signing doesn't reset review actions (and vice versa)
- Accept risk with/without note

**Issues remaining counter:**
- Counts only findings (not pre-signing alerts)
- Decrements on apply, accept risk, dismiss
- Returns 0 when all findings have actions
- Ignores acceptable clauses and alerts

**Progressive loading states:**
- idle → quick_scan_only on contract load with cached data
- quick_scan_only → loading on deep review trigger
- loading → complete when review call finishes
- Pre-signing result merges into complete phase when manually triggered
- All 6 completion sequences tested (see Architecture section)

**Import resilience (fire-and-forget quick scan):**
- Quick scan API throws → import succeeds, `detectedParties` from regex (if available)
- Quick scan returns invalid JSON → import succeeds, quick scan data is null
- Quick scan times out → import succeeds within normal time
- Quick scan succeeds but DB write fails → import succeeds, contract row unchanged
- Rate limit exceeded → quick scan skipped, import succeeds

### Layer 2: Integration Tests

**Quick scan API:**
- Real Haiku call with prime-broker.docx opening → valid extraction
- `suggestedUserPartyIndex` present and correct
- Org name matching against extracted parties (server-side fuzzy verify)
- Auth: non-editors get 403
- Failed quick scan doesn't break import (fire-and-forget)
- In-memory throttle: 11th call in 1 minute is skipped

**Regex party detection:**
- Real prime-broker.docx → extracts both party names from preamble
- Fuzzy match against org name identifies user party
- Contract with no standard preamble → returns null (falls through to quick scan)

**Pre-signing API:**
- Real Haiku call with contract containing blank fields → alerts detected
- Contract with no issues → empty alerts array
- Auth + party scoping

**Deep review API (fintech):**
- Real contract → fintech-relevant findings (regulatory, compliance, SLA)
- Party names appear in findings text
- Executive summary contains exposure paragraph
- No preSigningAlerts in result
- Prompt caching verified (second call's input tokens < first call's)

**Independent execution:**
- Separate fetch for review and pre-signing → each returns independently
- Finding actions with composite keys don't conflict across features

### Layer 3: Component Tests (Vitest + Testing Library)

**WalkthroughHeader:**
- Renders quick scan data when review not yet loaded
- Transitions to review data when complete
- Shows loading indicator during deep review
- Counter appears only when review complete
- Party names visible in header

**Progressive rendering:**
- Quick scan content visible immediately
- Full walkthrough renders after review completes
- Red flag preview cards disappear when real findings arrive
- Pre-signing alerts merge into walkthrough when manually triggered
- "Run pre-signing checks" button visible after review completes

**Party confirmation card (in NewContractDialog):**
- Renders immediately when regex detects parties
- Shows "Analyzing..." banner when regex fails, transitions to card on quick scan complete
- Swap button flips user/counterparty
- Editable text fields for generic party names
- Confirm updates contract via PATCH

All existing component tests (ReviewFindingCard, AcceptableClauseRow, PreSigningAlertRow, margin indicators) remain as specified — no changes needed.

### Layer 4: Eval Suite (AI Quality)

**Manual review only for v2 launch.** Run the fintech prompt on test contracts and review output by eye. Automated eval with snapshot baselines deferred to post-launch.

**Manual review checklist:**

- Run review on prime-broker.docx → verify findings cover: margin, collateral, settlement, regulatory
- Run review on payments agreement → verify findings cover: settlement, chargebacks, PCI, scheme compliance
- Run review on BaaS agreement → verify findings cover: sponsor bank oversight, licensing, SAR escalation
- At least 1 finding mentions "obligation" with type, party, deadline
- Acceptable clauses mention standard obligations where relevant
- Executive summary contains liability cap figure or "uncapped"
- Lists uncapped carve-outs by name, mentions indemnity scope
- Has a plain-English worst-case sentence
- Findings mention parties by name (not "counterparty")
- One-sided findings state which party is favored by name

---

## Migration Plan

### Database Migration

```sql
-- Add party + quick scan columns to contracts table
ALTER TABLE contracts ADD COLUMN user_party_name TEXT DEFAULT NULL;
ALTER TABLE contracts ADD COLUMN counterparty_name TEXT DEFAULT NULL;
ALTER TABLE contracts ADD COLUMN quick_scan JSONB DEFAULT NULL;

-- Migrate finding actions: transform keys and values
-- Keys: "¶7" → "review:¶7" (all v1 actions were review)
-- Values: "dismissed" → { "action": "dismissed" }
UPDATE contract_ai_analyses
SET finding_actions = (
  SELECT jsonb_object_agg(
    'review:' || key,
    CASE
      WHEN jsonb_typeof(value) = 'string' THEN jsonb_build_object('action', value)
      ELSE value
    END
  )
  FROM jsonb_each(finding_actions)
)
WHERE finding_actions IS NOT NULL
  AND finding_actions != '{}'::jsonb;
```

No data backfill for quick scan. Existing contracts get quick scan data populated on next upload or manual trigger.

### Finding Actions Migration

Batch SQL migration (above) transforms all existing `findingActions` to composite key format. Runtime normalizer (defensive) handles any rows missed by migration.

### Review Schema Migration

The review result schema changes (preSigningAlerts removed). Cached review results from v1 that contain preSigningAlerts will fail Zod validation. Handle via:

```typescript
// In cache read, strip preSigningAlerts from v1 cached results
function migrateReviewResult(raw: unknown): unknown {
  if (raw && typeof raw === "object" && "preSigningAlerts" in raw) {
    const { preSigningAlerts, ...rest } = raw as Record<string, unknown>;
    return rest;
  }
  return raw;
}
```

When the panel loads with a cached v1 review result (that had preSigningAlerts stripped) and no separate `feature="pre_signing"` cache row exists, show a subtle CTA: "Pre-signing checks available — click to run." This fires only the pre-signing call (~3-5s with Haiku), not a full re-analysis.

---

## File Structure

```
apps/web/
├── lib/ai/
│   ├── prompts/
│   │   ├── review.ts              # REWRITE: fintech-focused system prompt
│   │   ├── pre-signing.ts         # NEW: pre-signing checks prompt (Haiku)
│   │   ├── quick-scan.ts          # NEW: Haiku quick scan prompt
│   │   └── triage.ts              # EXISTING: unchanged
│   ├── schemas.ts                 # MODIFY: add quickScan (with suggestedUserPartyIndex) +
│   │                              #   preSigning schemas, remove preSigningAlerts from
│   │                              #   review schema, add 'clause' field to reviewFinding
│   ├── config.ts                  # MODIFY: add quick_scan + pre_signing model/tokens config
│   ├── pipeline.ts                # MODIFY: add quick_scan + pre_signing cases
│   ├── party-detection.ts         # NEW: regex preamble extraction, fuzzy org name match,
│   │                              #   generic name detection, smart text extraction
│   └── walkthrough.ts             # NEW: merge + sort logic, anchor sort key, types,
│                                  #   composite key helpers, normalizeFindingActions
├── components/editor/
│   ├── AIReviewPanel.tsx           # REWRITE: progressive loading + walkthrough layout
│   ├── WalkthroughHeader.tsx       # NEW: sticky summary + counter + toggle + party names
│   │                              #   + "Run pre-signing checks" button
│   ├── WalkthroughList.tsx         # NEW: document-order clause list
│   ├── RedFlagPreview.tsx          # NEW: quick scan red flag cards (shown during loading)
│   ├── AcceptableClauseRow.tsx     # NEW: compact green row
│   ├── ReviewFindingCard.tsx       # REWRITE: two-level disclosure, accept risk, clause name
│   ├── PreSigningAlertRow.tsx      # NEW: inline warning row
│   ├── AIReviewSummaryBar.tsx      # DELETE: replaced by WalkthroughHeader
│   ├── CardPrimitives.tsx          # MODIFY: add AcceptedBadge, NoteInput primitives
│   ├── AnnotationsPanel.tsx        # MINOR: pass new props through
│   ├── extensions/
│   │   └── AiMarginDecorations.ts  # NEW: ProseMirror decoration plugin
│   └── hooks/
│       ├── useAiAnalysis.ts        # REWRITE: progressive states, quick scan, separate fetches
│       └── useApplyFinding.ts      # MINOR: no changes (apply flow unchanged)
├── app/
│   ├── api/contracts/[contractId]/
│   │   ├── quick-scan/route.ts     # NEW: standalone quick scan endpoint
│   │   ├── import/route.ts         # MODIFY: regex party detection + fire-and-forget quick scan
│   │   ├── route.ts                # MODIFY: accept party name fields in PATCH
│   │   ├── ai/analyze/route.ts     # MODIFY: support pre_signing feature, inject party names
│   │   └── ai/findings/route.ts    # MODIFY: accept composite key format
│   └── (app)/dashboard/_components/
│       ├── NewContractDialog.tsx    # MODIFY: party confirmation with swap + editable fields
│       └── PartyConfirmationStep.tsx # NEW: swap button, editable fields, polling for quick scan
└── tests/unit/ai/
    ├── quick-scan.test.ts           # NEW: quick scan prompt + schema + smart extraction tests
    ├── pre-signing.test.ts          # NEW: pre-signing prompt + schema tests
    ├── review-prompt.test.ts        # REWRITE: fintech prompt coverage tests
    ├── review-schema.test.ts        # MODIFY: remove preSigningAlerts, add clause field
    ├── walkthrough.test.ts          # NEW: merge, sort, filter, progressive loading,
    │                                #   6 completion sequences
    ├── finding-actions.test.ts      # NEW: composite keys, normalization, accept risk
    ├── party-detection.test.ts      # NEW: regex extraction, fuzzy match, generic name detection
    ├── import-resilience.test.ts    # NEW: fire-and-forget quick scan failure paths (4 cases)
    └── margin-indicators.test.ts    # NEW: decoration computation

packages/db/src/schema/
└── contracts.ts                    # MODIFY: add party names + quick_scan JSONB column

packages/db/drizzle/
├── XXXX_add_party_quick_scan.sql   # NEW: add columns to contracts
└── XXXX_migrate_finding_actions.sql # NEW: composite key + object value migration
```

---

## Performance Estimates

| Operation | Latency | Cost | Notes |
|---|---|---|---|
| Regex party detection | ~0ms | Free | Server-side during import, no API call |
| Quick scan (Haiku) | ~3-5s | ~$0.003 | Fire-and-forget during import. Smart text extraction (~1500 chars + party patterns). |
| Deep review (Sonnet, fintech prompt) | ~25-40s | ~$0.15-0.25 | Longer prompt (~3.5k tokens) but effort=low, no thinking |
| Pre-signing checks (Haiku) | ~3-5s | ~$0.003 | Manual trigger. Pattern matching tasks — Haiku is sufficient. |
| Prompt cache savings (repeat analyses) | — | ~90% input savings | Same feature type across different contracts. No cross-feature caching. |
| Quick scan cache read | <5ms | Free | Single JSONB column on contracts table, no join needed |
| Walkthrough item merge + sort | <1ms | — | In-memory, ~50 items max |
| Margin decoration build | <5ms | — | One pass over anchor map |
| Sticky header scroll | 0ms | — | Pure CSS, no JS scroll listener |
| Issues remaining recompute | <1ms | — | Memoized, updates on action |

**Time-to-party-confirmation:** ~0ms (regex) or ~3-5s (Haiku fallback)
**Time-to-first-useful-content:** ~0s (cached quick scan from upload)
**Time-to-full-results:** ~25-40s (deep review call)
**Time-to-pre-signing-alerts:** ~3-5s (manual trigger, Haiku)
**v1 comparison:** ~90s to anything → 0ms party / 0s summary / 3-5s pre-signing / 25-40s full review

---

## Security

- **Quick scan auth:** Runs server-side during import (inherits import route auth). Standalone endpoint uses `resolveContractAccess()`.
- **Party detection auth:** Same as quick scan — editors/owners only.
- **Party names in prompts:** Sent to Claude API (same security boundary as contract text).
- **Accept risk notes:** Stored in `findingActions` JSONB. Same access controls as existing finding actions.
- **No new PII exposure:** Party names are already in the contract text. Quick scan data is derivative.
- **Pre-signing isolation:** Cached separately (feature="pre_signing"). Same party-scoped cache key.
- **API key:** Anthropic API key server-side only, never exposed to frontend.

---

## Rollout

### Phase 1: Party Detection + Quick Scan (Week 1)

- Regex party detection (`party-detection.ts`): preamble extraction, fuzzy org name match, generic name detection
- Smart text extraction for quick scan input
- Quick scan prompt + schema (with `suggestedUserPartyIndex`) + Haiku pipeline integration
- Server-side fuzzy verification of Claude's party suggestion
- Import route: regex detection (sync) + fire-and-forget quick scan (async)
- In-memory quick scan throttle (10/min/org)
- PartyConfirmationStep: swap button, editable fields, polling for quick scan
- Contract table migration (party names + `quick_scan` JSONB column)
- Finding actions batch SQL migration (composite keys + object values)
- Editor chrome bar (contract type + parties + risk badge)
- Unit tests: regex extraction, smart text extraction, quick scan, import resilience (4 failure cases)

### Phase 2: Fintech Prompt + Pre-Signing Separation (Week 1-2)

- Rewrite review prompt (fintech-focused, all verticals)
- New pre-signing prompt + schema + Haiku pipeline integration
- Remove preSigningAlerts from review schema
- Review schema migration handler (strip preSigningAlerts from v1 cache + CTA)
- Manual eval: run fintech prompt on test contracts, review output by eye

### Phase 3: Progressive Loading + Walkthrough (Week 2-3)

- Rewrite AIReviewPanel with progressive states (`AIReviewState` discriminated union)
- WalkthroughHeader (sticky, counter, toggle, party names, `state: AIReviewState` prop)
- "Run pre-signing checks" manual trigger button
- WalkthroughList (document-order, three tiers)
- RedFlagPreview (quick scan red flags during loading)
- AcceptableClauseRow, PreSigningAlertRow
- Updated ReviewFindingCard (two-level disclosure, accept risk, clause names)
- `normalizeFindingActions` runtime helper (defensive, handles unmigrated rows)
- Walkthrough tests: merge/sort, 6 completion sequences, composite key actions

### Phase 4: Margin Indicators (Week 3)

- AiMarginDecorations Tiptap extension
- CSS for indicator states
- Bidirectional click (margin → panel, panel → editor)
- Tests
