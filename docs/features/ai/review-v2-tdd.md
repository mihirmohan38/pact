# TDD — AI Review v2: Guided Contract Walkthrough

**Feature:** Guided clause-by-clause review with party awareness, progress tracking, and risk acceptance
**Status:** Designed, not started
**PRD:** `docs/features/ai/review-v2-prd.md`
**Depends on:** AI Contract Review v1.0 (complete)

---

## Technical Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Party storage | `userPartyName` + `counterpartyName` on contracts table | Contract-level metadata, not per-analysis. Used by AI prompts, UI framing, future memory engine. |
| Party detection model | Claude Haiku on first ~2000 chars | Fast (<2s), cheap (~$0.001), high accuracy for party name extraction. Runs server-side during import. |
| Party detection trigger | Post-upload confirmation step in `NewContractDialog` | Early capture = all downstream features benefit. Upload is the natural moment. |
| Walkthrough order | Merge findings + acceptable, sort by `anchorId` numeric index | Document-order mapping. `¶1` < `¶2` < `¶13`. Anchors are sequential from extraction. |
| Finding actions schema | Migrate from `string` to `{ action, note? }` object | Backward compatible (migration handles old string values). Supports accept risk notes. |
| Margin indicators | ProseMirror `Decoration.widget` in left gutter | Participates in editor layout, scrolls naturally, no DOM overlay hacks. Cheap to compute from anchor map. |
| Margin indicator persistence | Stored in React state, derived from `reviewResult` + `findingActions` | Not in Yjs (would pollute collab state). Recomputed on mount from cached analysis. |
| Two-level disclosure | CSS height transition + internal state | Same pattern as existing `FindingSeverityGroup`. No new dependencies. |
| Sticky summary header | `position: sticky; top: 0; z-index: 10` within scroll container | Standard CSS sticky — no JS scroll listener needed. Panel already has `overflow-y-auto`. |
| Filter toggle state | Component-local `useState` (not persisted) | Resets to "show all" on each panel open. Not worth persisting — users re-orient each session. |

---

## Architecture

### Party Detection Flow

```
Upload .docx → NewContractDialog
    │
    ▼
POST /api/contracts/[id]/import  (existing)
    │ Returns: { json, metadata, commentCount, redlineCount, docDefaultFont }
    ▼
Client: extract first ~2000 chars from Tiptap JSON
    │
    ▼
POST /api/contracts/[id]/detect-parties  (NEW)
    │ Input: { text: string, orgName: string }
    │ Claude Haiku: "Extract the two contracting parties from this text"
    │ Match orgName against extracted parties
    │ Returns: { parties: [string, string], suggestedUserParty: string | null }
    ▼
Client: Show party confirmation step
    │ Pre-select suggestedUserParty if confident
    │ User confirms or switches
    ▼
PATCH /api/contracts/[id]  (existing route, new fields)
    │ Body: { userPartyName: "Wise Payments Ltd", counterpartyName: "BlackRock Fund Advisors" }
    ▼
contracts table updated
```

### Walkthrough Rendering Flow

```
Cached or fresh AI review result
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
    │ Sticky summary header (contract type, risk, issues remaining)
    │ Clause rows (three visual tiers)
    ▼
Compute margin decorations
    │ For each anchorId → resolve to editor position
    │ Create Decoration.widget at paragraph start
    │ Color based on clause state (acceptable/finding/resolved)
```

---

## Data Model Changes

### 1. Contracts Table — Party Fields

Add two nullable text columns to `packages/db/src/schema/contracts.ts`:

```typescript
// New columns on contracts table
userPartyName: text("user_party_name"),       // "Wise Payments Ltd"
counterpartyName: text("counterparty_name"),  // "BlackRock Fund Advisors"
```

**Migration:** Add columns with `ALTER TABLE contracts ADD COLUMN ... TEXT DEFAULT NULL`. No backfill — existing contracts get party detection on next AI review.

### 2. Finding Actions Schema — Accept Risk + Notes

Current `findingActions` JSONB:
```json
{ "¶13": "dismissed", "¶15": "applied" }
```

New schema:
```json
{
  "¶13": { "action": "dismissed" },
  "¶15": { "action": "applied" },
  "¶7":  { "action": "accepted_risk", "note": "Already negotiated in side letter" },
  "¶22": { "action": "accepted_risk" }
}
```

**Backward compatibility:** The PATCH endpoint and frontend hook must handle both formats during transition:

```typescript
// Normalize legacy format
function normalizeFindingAction(
  value: string | { action: string; note?: string }
): { action: string; note?: string } {
  if (typeof value === "string") return { action: value };
  return value;
}
```

**Zod schema for PATCH validation:**

```typescript
const findingActionSchema = z.object({
  action: z.enum(["dismissed", "applied", "accepted_risk"]),
  note: z.string().max(500).optional(),
});

const findingActionsPayload = z.record(
  z.string(),  // anchorId
  findingActionSchema,
);
```

### 3. Walkthrough Item Type

New unified type for the merged clause list:

```typescript
type WalkthroughItem =
  | { type: "acceptable"; anchorId: string; clause: string; summary: string }
  | { type: "finding"; anchorId: string; finding: ReviewFinding; action?: FindingAction }
  | { type: "alert"; anchorId: string | null; alert: PreSigningAlert };

// Sort key: extract numeric index from anchorId
function anchorSortKey(anchorId: string | null): number {
  if (!anchorId) return Infinity; // alerts without anchors go to end
  const match = anchorId.match(/¶(\d+)/);
  return match ? parseInt(match[1], 10) : Infinity;
}
```

---

## API Changes

### New Route: Detect Parties

`POST /api/contracts/[contractId]/detect-parties`

```typescript
// Request
{
  text: string;      // First ~2000 chars of contract text
  orgName: string;   // User's org name for matching
}

// Response
{
  parties: [string, string];          // Two extracted party names
  suggestedUserParty: string | null;  // Best match to orgName, or null if no confident match
}
```

**Implementation:**
- Uses Claude Haiku (`claude-haiku-4-5-20251001`) — fast, cheap
- System prompt: "Extract the two contracting parties from this contract excerpt. Return their full legal names."
- Structured output (JSON schema constrained) — no retries needed
- Fuzzy match `orgName` against extracted parties (case-insensitive substring + Levenshtein)
- Auth: `resolveContractAccess()` — editors/owners only

**Cost:** ~$0.001 per call (~500 input tokens + ~50 output tokens with Haiku pricing).

### Modified Route: Update Contract

`PATCH /api/contracts/[contractId]`

Add `userPartyName` and `counterpartyName` to the update schema:

```typescript
const UpdateContractSchema = z.object({
  title: z.string().min(1).max(500).optional(),
  contractType: z.string().max(100).optional(),
  userPartyName: z.string().max(200).optional(),
  counterpartyName: z.string().max(200).optional(),
});
```

### Modified Route: AI Analyze

`POST /api/contracts/[contractId]/ai/analyze`

Inject party names into the review prompt:

```typescript
// In analyze route handler, when building review prompt:
const contract = ctx.contract;
const partyContext = {
  callerParty: ctx.party,
  partyNames: contract.userPartyName && contract.counterpartyName
    ? { user: contract.userPartyName, counterparty: contract.counterpartyName }
    : undefined,
};
```

The prompt builder uses party names to frame instructions:

```
<context>
You are reviewing this contract on behalf of: Wise Payments Ltd
The counterparty is: BlackRock Fund Advisors
Frame all findings from Wise's perspective. When a clause is one-sided,
state which party it favors by name.
</context>
```

### Modified Route: PATCH Finding Actions

`PATCH /api/contracts/[contractId]/ai/findings`

Update validation to accept the new object format:

```typescript
// Request body
{
  analysisId: string;
  actions: Record<string, { action: "dismissed" | "applied" | "accepted_risk"; note?: string }>
}
```

Backward compatible — normalize on read (see Data Model section).

---

## Prompt Changes

### Review Prompt — Party Framing

Modify `apps/web/lib/ai/prompts/review.ts`:

```typescript
interface ReviewPromptInput {
  markdown: string;
  metadata: { /* unchanged */ };
  callerParty: "internal" | "counterparty";
  partyNames?: {
    user: string;        // "Wise Payments Ltd"
    counterparty: string; // "BlackRock Fund Advisors"
  };
}
```

**System prompt addition** (after role definition):

```
When a clause disproportionately favors one party, name that party explicitly.
Example: "This clause favors BlackRock — Wise has no equivalent protection."
Do NOT use generic terms like "the counterparty" or "the other party" when
party names are provided.
```

**User message context block** (after contract text):

```
<context>
Reviewing on behalf of: {partyNames.user}
Counterparty: {partyNames.counterparty}
Frame all findings from {partyNames.user}'s perspective.
</context>
```

### Review Prompt — Clause Names

Add instruction to emit clause names (section headings) in findings:

```
For each finding, include the clause name (e.g., "Limitation of Liability",
"Indemnification") in the 'clause' field. If the clause has a section number,
include it (e.g., "Limitation of Liability (§7.2)"). This is displayed to
the user as the finding header.
```

**Schema change** — add `clause` field to `reviewFindingSchema`:

```typescript
const reviewFindingSchema = z.object({
  anchorId: z.string(),
  clause: z.string(),  // NEW: "Limitation of Liability (§7.2)"
  severity: z.enum(["critical", "notable", "informational"]),
  // ... rest unchanged
});
```

---

## Frontend Changes

### Component Architecture

```
AnnotationsPanel (existing — tab switcher)
└── AIReviewPanel (REWRITE)
    ├── WalkthroughHeader (NEW — sticky summary)
    │   ├── Contract type + risk badge
    │   ├── Issues remaining counter
    │   ├── Executive summary (collapsible)
    │   ├── Stale banner (if applicable)
    │   └── Filter toggle ("Show OK clauses")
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
└── AiMarginDecorations (NEW — Tiptap decoration plugin)
    └── Renders colored dots/checks in editor left gutter

NewContractDialog (existing)
└── PartyConfirmationStep (NEW — post-upload party picker)
```

### Deleted/Replaced Components

| Component | Fate |
|---|---|
| `FindingSeverityGroup` | **Deleted** — replaced by document-order `WalkthroughList` |
| `AIReviewSummaryBar` | **Replaced** by `WalkthroughHeader` (sticky, with counter + toggle) |

### New Component: WalkthroughHeader

```typescript
interface WalkthroughHeaderProps {
  result: ContractReviewResult;
  issuesRemaining: number;
  isStale: boolean;
  analysisCreatedAt: string | null;
  showAcceptable: boolean;
  onToggleAcceptable: (show: boolean) => void;
  onReanalyze: () => void;
}
```

**Layout:**
```
┌─────────────────────────────────────────────┐  ← sticky top
│  Master Services Agreement     Medium risk   │
│  3 issues remaining                          │
│                                              │
│  ▾ This MSA contains several clauses that    │
│    favor BlackRock, particularly around...   │
│                                              │
│  ☐ Show OK clauses                           │
├─────────────────────────────────────────────┤
```

- `position: sticky; top: 0` within the panel's `overflow-y-auto` container
- `bg-white` with `shadow-[0_1px_3px_rgba(0,0,0,0.06)]` bottom shadow
- `z-index: 10` to overlay scrolling content
- Executive summary defaults to expanded, remembers collapse state per session

### New Component: AcceptableClauseRow

```typescript
interface AcceptableClauseRowProps {
  clause: string;       // "Governing Law (§1)"
  summary: string;      // "Standard NY governing law."
  anchorId: string;
  onGoTo: (anchorId: string) => void;
}
```

Renders as a compact row (~36px height):
```tsx
<div className="flex items-center gap-2.5 px-6 py-2 cursor-pointer
                hover:bg-black/[0.025] transition-colors duration-150">
  <CheckCircle2 size={13} className="text-[oklch(0.60_0.12_145)] shrink-0" />
  <span className="text-[13px] font-medium text-foreground truncate">
    {clause}
  </span>
  <span className="text-[13px] text-muted-foreground truncate flex-1">
    {summary}
  </span>
</div>
```

### Modified Component: ReviewFindingCard

Key changes from v1:

1. **Show clause name** instead of `(¶13)`:
   ```tsx
   // Before
   <span className="text-[11px] text-foreground/30">(¶13)</span>
   // After
   <span className="text-[11px] font-medium text-foreground/30">
     {finding.clause}
   </span>
   ```

2. **Severity-tinted card background:**
   ```typescript
   const SEVERITY_BG: Record<Severity, string> = {
     critical: "bg-[oklch(0.98_0.015_25)]",
     notable: "bg-[oklch(0.98_0.01_70)]",
     informational: "transparent",
   };
   ```

3. **Two-level disclosure:**
   ```typescript
   const [detailLevel, setDetailLevel] = useState<0 | 1 | 2>(
     finding.severity === "critical" ? 1 : 0
   );
   // 0 = collapsed (one-line finding + actions)
   // 1 = first expand (rationale + current/suggested + actions)
   // 2 = full context (+ market standard + negotiability + fallback)
   ```

4. **Accept risk button:**
   ```tsx
   <ActionButton onClick={() => onAcceptRisk(finding.anchorId)} variant="ghost">
     Accept risk
   </ActionButton>
   ```

5. **Accepted state with optional note:**
   ```tsx
   {isAccepted && (
     <div className="mt-2">
       <span className="text-[11px] font-medium text-[oklch(0.45_0.15_145)]">
         ✓ Accepted
       </span>
       {action?.note && (
         <p className="text-xs text-muted-foreground mt-1 italic">
           {action.note}
         </p>
       )}
       {!action?.note && showNoteInput && (
         <input
           type="text"
           placeholder="Add a note (optional)..."
           className="mt-1.5 w-full text-xs border-b border-black/[0.08]
                      bg-transparent py-1 text-muted-foreground
                      placeholder:text-foreground/20 focus:outline-none
                      focus:border-primary/40"
           onBlur={handleNoteSave}
           onKeyDown={(e) => e.key === "Enter" && handleNoteSave(e)}
         />
       )}
     </div>
   )}
   ```

### New Component: PreSigningAlertRow

```typescript
interface PreSigningAlertRowProps {
  alert: PreSigningAlert;
  onGoTo?: (anchorId: string) => void;
}
```

Renders as a compact warning row (distinct from findings):
```tsx
<div className="flex items-start gap-2.5 px-6 py-3 bg-[oklch(0.97_0.02_25)]
                rounded-lg mx-3 my-1">
  <AlertTriangle size={13} className="text-[oklch(0.55_0.18_25)] shrink-0 mt-0.5" />
  <div>
    <span className="text-[11px] font-semibold uppercase tracking-wide
                     text-[oklch(0.50_0.18_25)]">
      {alertTypeLabel(alert.alertType)}
    </span>
    <p className="text-[13px] text-muted-foreground leading-relaxed mt-0.5">
      {alert.description}
    </p>
  </div>
</div>
```

### New Component: PartyConfirmationStep

Renders within `NewContractDialog` after successful upload:

```typescript
interface PartyConfirmationStepProps {
  parties: [string, string];
  suggestedUserParty: string | null;
  onConfirm: (userParty: string, counterparty: string) => void;
  loading: boolean;
}
```

**Layout:**
```
┌──────────────────────────────────────────────┐
│  Contract uploaded successfully               │
│                                               │
│  We found two parties:                        │
│                                               │
│  ● Wise Payments Ltd  ← pre-selected         │
│  ○ BlackRock Fund Advisors                    │
│                                               │
│  Identifying your party helps AI review       │
│  frame findings from your perspective.        │
│                                               │
│              [Confirm & Open →]               │
└──────────────────────────────────────────────┘
```

- Radio buttons for party selection
- Auto-selects `suggestedUserParty` if present
- If neither party matches, user selects manually
- Styled consistently with dialog (uses existing Dialog/modal primitives)

### New Plugin: AiMarginDecorations

Tiptap extension that renders colored indicators in the editor's left gutter.

```typescript
// apps/web/components/editor/extensions/AiMarginDecorations.ts

import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

interface MarginIndicator {
  pos: number;           // Document position of the paragraph start
  status: "acceptable" | "finding_unresolved" | "finding_resolved";
  severity?: "critical" | "notable" | "informational";
}

export const AiMarginDecorations = Extension.create({
  name: "aiMarginDecorations",

  addProseMirrorPlugins() {
    const pluginKey = new PluginKey("aiMarginDecorations");

    return [
      new Plugin({
        key: pluginKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, decorations) => {
            // Check for metadata updates (set via setMeta)
            const meta = tr.getMeta(pluginKey);
            if (meta?.indicators) {
              return buildDecorationSet(tr.doc, meta.indicators);
            }
            // Map existing decorations through document changes
            return decorations.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations(state) {
            return pluginKey.getState(state);
          },
        },
      }),
    ];
  },
});

function buildDecorationSet(
  doc: ProseMirrorNode,
  indicators: MarginIndicator[]
): DecorationSet {
  const decorations = indicators.map((ind) => {
    const widget = document.createElement("div");
    widget.className = `ai-margin-indicator ai-margin-${ind.status}`;
    if (ind.severity) widget.classList.add(`ai-margin-severity-${ind.severity}`);
    return Decoration.widget(ind.pos, widget, { side: -1 });
  });
  return DecorationSet.create(doc, decorations);
}
```

**CSS** (in `globals.css`):
```css
.ai-margin-indicator {
  position: absolute;
  left: -24px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  cursor: pointer;
  transition: opacity 0.15s;
}
.ai-margin-acceptable { background: oklch(0.65 0.12 145); opacity: 0.5; }
.ai-margin-finding_unresolved.ai-margin-severity-critical { background: oklch(0.55 0.18 25); }
.ai-margin-finding_unresolved.ai-margin-severity-notable { background: oklch(0.55 0.12 70); }
.ai-margin-finding_unresolved.ai-margin-severity-informational { background: oklch(0.55 0.05 0); opacity: 0.5; }
.ai-margin-finding_resolved { background: oklch(0.55 0.15 145); }
```

**Update trigger:** When `reviewResult` or `findingActions` change, recompute `MarginIndicator[]` from anchor map and dispatch via `editor.view.dispatch(tr.setMeta(pluginKey, { indicators }))`.

### Hook Changes: useAiAnalysis

Add to the existing hook:

```typescript
// New state
const [findingActions, setFindingActions] = useState<
  Record<string, { action: string; note?: string }>
>({});

// New computed values
const issuesRemaining = useMemo(() => {
  if (!reviewResult) return 0;
  return reviewResult.findings.filter(
    (f) => !findingActions[f.anchorId]
  ).length;
}, [reviewResult, findingActions]);

// New method
function acceptRisk(anchorId: string, note?: string) {
  setFindingActions((prev) => ({
    ...prev,
    [anchorId]: { action: "accepted_risk", ...(note ? { note } : {}) },
  }));
  debouncedPersistActions();
}

// Updated walkthrough items builder
const walkthroughItems = useMemo((): WalkthroughItem[] => {
  if (!reviewResult) return [];

  const items: WalkthroughItem[] = [
    ...reviewResult.acceptable.map((a) => ({
      type: "acceptable" as const,
      anchorId: a.anchorId,
      clause: a.clause,
      summary: a.summary,
    })),
    ...reviewResult.findings
      .filter((f) => findingActions[f.anchorId]?.action !== "dismissed")
      .map((f) => ({
        type: "finding" as const,
        anchorId: f.anchorId,
        finding: f,
        action: findingActions[f.anchorId],
      })),
    ...reviewResult.preSigningAlerts.map((a) => ({
      type: "alert" as const,
      anchorId: a.anchorId,
      alert: a,
    })),
  ];

  return items.sort((a, b) => anchorSortKey(a.anchorId) - anchorSortKey(b.anchorId));
}, [reviewResult, findingActions]);
```

### Hook Changes: NewContractDialog State

Add party detection state to the dialog:

```typescript
// New states in NewContractDialog
const [dialogStep, setDialogStep] = useState<
  "form" | "uploading" | "party_confirm" | "done"
>("form");
const [detectedParties, setDetectedParties] = useState<{
  parties: [string, string];
  suggestedUserParty: string | null;
} | null>(null);

// After successful import, trigger party detection:
async function handleImportSuccess(tiptapJson: object) {
  const text = extractPlainText(tiptapJson).slice(0, 2000);
  const orgName = session.activeOrganization?.name ?? "";

  try {
    const res = await fetch(`/api/contracts/${contractId}/detect-parties`, {
      method: "POST",
      body: JSON.stringify({ text, orgName }),
    });
    const data = await res.json();
    setDetectedParties(data);
    setDialogStep("party_confirm");
  } catch {
    // Party detection failed — proceed without it (non-blocking)
    navigateToEditor(contractId);
  }
}
```

---

## Testing Strategy

### Layer 1: Unit Tests

**Party detection:**
- Haiku prompt produces valid JSON with two party names
- Org name matching: exact match, substring match, case-insensitive, no match
- Edge cases: one party only, three+ parties (return first two), no parties found

**Walkthrough item merging:**
- Findings + acceptable + alerts sorted by anchor index
- Dismissed findings excluded from list
- Applied/accepted findings included with action data
- Alerts without anchors (null) sorted to end
- Empty results: no findings, no acceptable, no alerts

**Finding actions normalization:**
- Legacy string format (`"dismissed"`) normalizes to `{ action: "dismissed" }`
- New object format passes through unchanged
- Accept risk with note preserved
- Accept risk without note: no `note` key in output

**Issues remaining counter:**
- Counts only findings without actions
- Decrements on apply, accept risk, dismiss
- Returns 0 when all findings have actions
- Ignores acceptable clauses and alerts

**Margin indicator computation:**
- Builds correct indicator for each anchor
- Acceptable → `acceptable` status
- Unresolved finding → `finding_unresolved` with severity
- Applied/accepted finding → `finding_resolved`
- Dismissed finding → no indicator
- Missing anchor position → skipped (no crash)

### Layer 2: Integration Tests

**Party detection API:**
- Real Haiku call with sample contract text → valid party extraction
- Org name matching against extracted parties
- Auth: non-editors get 403
- Invalid contract ID → 404

**Finding actions PATCH:**
- Accept risk action persists correctly
- Accept risk with note persists correctly
- Legacy format still accepted (backward compat)
- Normalize on read: mixed old/new format in same JSONB

**Walkthrough rendering:**
- Cached results render in document order
- Filter toggle hides/shows acceptable rows
- Sticky header shows correct issues remaining count
- Stale banner appears when document changed

### Layer 3: Component Tests (Vitest + Testing Library)

**WalkthroughHeader:**
- Renders contract type and risk badge
- Shows correct issues remaining count
- Counter updates when props change
- Toggle fires callback
- Stale banner visible when `isStale=true`

**ReviewFindingCard (v2):**
- Collapsed state shows one-liner + actions
- Level 1 expand shows rationale + current/suggested
- Level 2 expand shows market standard + negotiability + fallback
- Accept risk click fires callback
- Note input appears after accept risk
- Note saves on blur and Enter
- Applied state shows badge, no actions
- Accepted state shows badge + optional note

**AcceptableClauseRow:**
- Renders clause name + summary
- Click fires onGoTo with correct anchorId
- Truncates long names gracefully

**PartyConfirmationStep:**
- Renders two radio buttons with party names
- Pre-selects suggested party
- Confirm button fires callback with correct user/counterparty
- Handles no suggestion (nothing pre-selected)

### Layer 4: Eval Suite (AI Quality)

**Party-framed findings:**
- Run review with party names set → findings mention parties by name
- Run review without party names → findings use generic terms
- Verify "favors [counterparty name]" appears in one-sided findings

---

## Migration Plan

### Database Migration

```sql
-- Add party columns to contracts table
ALTER TABLE contracts ADD COLUMN user_party_name TEXT DEFAULT NULL;
ALTER TABLE contracts ADD COLUMN counterparty_name TEXT DEFAULT NULL;
```

No data backfill. Existing contracts get party detection on next AI review (or skip it).

### Finding Actions Migration

No DB migration needed — `findingActions` is JSONB. The frontend normalizes on read:

```typescript
// In useAiAnalysis, when loading cached findingActions:
const normalized = Object.fromEntries(
  Object.entries(raw).map(([key, value]) => [
    key,
    typeof value === "string" ? { action: value } : value,
  ])
);
```

Old format writes continue to work. New writes use object format. Gradual migration.

---

## File Structure

```
apps/web/
├── lib/ai/
│   ├── prompts/review.ts          # MODIFY: add party context, clause name instruction
│   ├── schemas.ts                 # MODIFY: add 'clause' field to reviewFindingSchema
│   ├── detect-parties.ts          # NEW: Haiku party extraction + org name matching
│   └── walkthrough.ts             # NEW: merge + sort logic, anchor sort key, types
├── components/editor/
│   ├── AIReviewPanel.tsx           # REWRITE: walkthrough layout
│   ├── WalkthroughHeader.tsx       # NEW: sticky summary + counter + toggle
│   ├── WalkthroughList.tsx         # NEW: document-order clause list
│   ├── AcceptableClauseRow.tsx     # NEW: compact green row
│   ├── ReviewFindingCard.tsx       # REWRITE: two-level disclosure, accept risk, clause name
│   ├── PreSigningAlertRow.tsx      # NEW: inline warning row
│   ├── AIReviewSummaryBar.tsx      # DELETE: replaced by WalkthroughHeader
│   ├── CardPrimitives.tsx          # MODIFY: add AcceptedBadge, NoteInput primitives
│   ├── AnnotationsPanel.tsx        # MINOR: pass new props through
│   ├── extensions/
│   │   └── AiMarginDecorations.ts  # NEW: ProseMirror decoration plugin
│   └── hooks/
│       ├── useAiAnalysis.ts        # MODIFY: walkthrough items, issuesRemaining, acceptRisk
│       └── useApplyFinding.ts      # MINOR: no changes (apply flow unchanged)
├── app/
│   ├── api/contracts/[contractId]/
│   │   ├── detect-parties/route.ts # NEW: party detection endpoint
│   │   ├── ai/analyze/route.ts     # MODIFY: inject party names into prompt
│   │   └── ai/findings/route.ts    # MODIFY: accept new action format
│   └── (app)/dashboard/_components/
│       ├── NewContractDialog.tsx    # MODIFY: add party confirmation step
│       └── PartyConfirmationStep.tsx # NEW: radio picker + helper text
└── tests/unit/ai/
    ├── walkthrough.test.ts         # NEW: merge, sort, filter, counter logic
    ├── finding-actions.test.ts     # NEW: normalization, accept risk, notes
    ├── detect-parties.test.ts      # NEW: extraction, matching, edge cases
    └── margin-indicators.test.ts   # NEW: decoration computation

packages/db/src/schema/
└── contracts.ts                    # MODIFY: add userPartyName, counterpartyName columns

packages/db/drizzle/
└── XXXX_add_party_names.sql        # NEW: migration
```

---

## Performance Estimates

| Operation | Latency | Notes |
|---|---|---|
| Party detection (Haiku) | ~1-2s | Runs during upload confirmation step, not blocking |
| Walkthrough item merge + sort | <1ms | In-memory, ~50 items max |
| Margin decoration build | <5ms | One pass over anchor map |
| Sticky header scroll | 0ms | Pure CSS, no JS scroll listener |
| Issues remaining recompute | <1ms | Memoized, updates on action |

No regression from v1 on analysis latency (prompt changes are minimal). Party detection adds ~1-2s to the upload flow but runs in the background while the user reads the confirmation step.

---

## Security

- **Party detection auth:** Uses `resolveContractAccess()`. Non-editors cannot trigger.
- **Party names in prompts:** Sent to Claude API (same security boundary as contract text).
- **Accept risk notes:** Stored in `findingActions` JSONB on `contract_ai_analyses`. Same access controls as existing finding actions.
- **No new PII exposure:** Party names are already in the contract text that's sent to Claude. Storing them on the contracts table doesn't create new exposure.

---

## Rollout

### Phase 1: Core Walkthrough (Week 1-2)

- Rewrite `AIReviewPanel` with document-order layout
- `WalkthroughHeader` (sticky, counter, toggle)
- `AcceptableClauseRow` (compact green rows)
- `PreSigningAlertRow` (inline alerts)
- Updated `ReviewFindingCard` (two-level disclosure, clause names)
- Accept risk action + optional notes
- Finding actions schema migration
- Unit + component tests

### Phase 2: Party Detection (Week 2-3)

- `detect-parties` API route + Haiku prompt
- `PartyConfirmationStep` in `NewContractDialog`
- Party fields on contracts table + migration
- Review prompt party framing
- Integration tests + eval suite

### Phase 3: Margin Indicators (Week 3)

- `AiMarginDecorations` Tiptap extension
- CSS for indicator states
- Bidirectional click (margin → panel, panel → editor)
- Tests
