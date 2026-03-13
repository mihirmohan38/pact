# PRD — AI Review v2: Guided Contract Walkthrough

**Feature:** Guided clause-by-clause review with party awareness, progress tracking, and risk acceptance
**Status:** Designed, not started
**Depends on:** AI Contract Review v1.0 (complete), Phase 5 Sharing (complete)
**Supersedes:** v1.0 UX (severity-grouped findings list → document-order walkthrough)

---

## Problem

### The v1 Experience (What's Wrong)

AI Contract Review v1 delivers accurate analysis, but the **UX doesn't match how people actually review contracts**. When a user at Wise uploads a BlackRock MSA and clicks "Run AI Review," they get:

1. **A severity-grouped dump.** Findings are bucketed into Critical → Notable → Informational. This means the user is jumping between severity buckets, not reading the contract. They have no sense of the document's structure or flow.

2. **Zero context building.** The clauses the AI found acceptable — the ones that build the user's mental model of "what's fine" — are hidden in a collapsed section at the very bottom. The user can't efficiently skim through the contract because the green-light clauses are invisible.

3. **No progress tracking.** There's no indicator of "I've reviewed 5 of 12 findings." Dismissed findings disappear, applied ones get muted, but the summary bar still says "3 critical" even after you've handled all 3. The user has no sense of completion.

4. **Visual uniformity.** Everything in the panel — summary, findings, acceptable clauses — uses the same card treatment (`CardShell` with `px-6 py-5`). At a glance, it's a wall of sameness. Hard to differentiate what's important from what's not.

5. **No party context.** The AI doesn't know which party the user is. "One-sided in BlackRock's favor" means something completely different depending on whether you're Wise or BlackRock. Findings say "favors the counterparty" but don't identify who that is.

6. **Wrong semantic actions.** The only actions are "Apply fix" and "Dismiss." Contract review has a critical third state: "I see the risk, I'm intentionally accepting it." Dismiss implies the finding is irrelevant. There's no way to say "I've read this, I understand, I'm proceeding."

7. **Pre-signing alerts are buried.** Blank fields, missing exhibits, and execution status warnings appear at the bottom of findings — after a potentially long list of clause-level issues. These should be the first thing the user sees.

### The Gap

The fundamental problem: v1 is a **findings list** when what users need is a **guided walkthrough**. The user wants to look at the AI Review and think: "ok, ok, ok, WAIT — this one's a problem, ok, ok, WARNING — missing clause here, ok." That requires seeing the whole contract through the AI's eyes, not just the problems.

---

## Vision

**One-click contract review that walks the user through every clause in document order** — building context on what's fine, flagging what needs attention, and tracking progress toward a fully-reviewed document.

The user should feel like they're flipping through a summarized version of the contract. Green clauses build confidence and context. Red/amber clauses demand attention. When they're done, the counter hits zero and they know they've reviewed everything.

### Key Shifts from v1

| v1 (Current) | v2 (Proposed) |
|---|---|
| Grouped by severity | Ordered by document position |
| Acceptable clauses hidden at bottom | Inline as compact green rows |
| Pre-signing alerts at bottom | Inline at document position |
| "Dismiss" only | "Apply fix" + "Accept risk" + "Dismiss" |
| No progress indicator | `X issues remaining` counter |
| No party context | Party detected at upload, framed in findings |
| Uniform card treatment | Three visual tiers (summary / acceptable / findings) |
| Single expand level | Two-level disclosure (detail → more context) |
| No in-document indicators | Editor margin dots showing review status |

---

## Users

Same as parent PRD (`docs/features/ai/contract-review-prd.md`):
- **Primary:** In-house counsel at growth-stage companies (1–5 person legal teams)
- **Secondary:** Business stakeholders who review/approve contracts but aren't lawyers
- **Tertiary:** SMB founders acting as their own legal team

**User context for this version:** The primary dogfood user is reviewing contracts at Wise, receiving documents from counterparties like BlackRock. The user wants to build context fast, identify the 3-5 clauses that actually matter, and resolve them — not read every line.

---

## Feature Set

### 1. Party Detection at Upload

**Problem:** The AI review can't say "this clause favors BlackRock" if it doesn't know you're Wise.

**Solution:** Capture which party the user represents at contract upload time. This becomes contract-level metadata used everywhere — AI prompts, finding framing, future memory engine.

#### Flow

1. User uploads a `.docx` via `NewContractDialog`
2. After successful upload + parsing, a lightweight confirmation step appears:

```
┌──────────────────────────────────────────┐
│  Contract uploaded successfully           │
│                                           │
│  We found two parties:                    │
│                                           │
│  ● Wise Payments Ltd (you)               │
│  ○ BlackRock Fund Advisors               │
│                                           │
│  Identifying your party helps AI review   │
│  frame findings from your perspective.    │
│                                           │
│              [Confirm & Open →]           │
└──────────────────────────────────────────┘
```

3. **Auto-detection:** Use Claude (Haiku — fast, cheap) to extract party names from the first ~2000 chars of the document. Match against the user's org name for a best guess. Pre-select the matching party.
4. **Fallback:** If no confident match, show both parties unselected. If parsing fails entirely, show a free-text input: "Enter your party name."
5. **Storage:** Saved on the `contracts` table as `userPartyName` and `counterpartyName` (both text, nullable).
6. **Editability:** Party names are editable from a contract settings/metadata view (future — not in this scope). For v2, set-once at upload.

#### For blank contracts (no upload)

When creating a blank contract (no `.docx` to parse), skip party detection. The party picker appears when the user first clicks "Run AI Review" — a small popover asks "Which party are you?" before analysis starts.

#### Impact

- AI review findings read: "This clause favors **BlackRock** — your liability is uncapped" instead of "One-sided language favoring the counterparty"
- Executive summary: "This MSA contains several clauses that favor BlackRock, particularly around..."
- Future: party context feeds into negotiation memory ("how did Wise handle this clause type in past deals?")

---

### 2. Document-Order Walkthrough

**The core UX change.** Replace severity-grouped findings with a single list that mirrors the contract's structure.

#### Clause Types (Three Visual Tiers)

**Tier 1 — Acceptable clauses (compact rows)**

```
✓  Governing Law (§1)              Standard NY governing law.
✓  Confidentiality (§4)            Mutual, 2-year survival, carve-outs present.
✓  Indemnification (§8)            Mutual indemnification, market terms.
```

- One line per clause. No card, no shadow, no expand toggle.
- Green check icon + clause name + one-line AI summary.
- Click navigates to that clause in the document.
- Compact padding (`py-2`) — these are list items, not cards.
- Visually lighter than finding cards to create clear hierarchy.

**Tier 2 — Findings (expandable cards)**

```
⚠  Limitation of Liability (§7)              CRITICAL · One-sided
   Liability cap applies only to BlackRock — no mutual cap.
   [Apply fix]  [Accept risk]  [Dismiss]       [▼ Detail]
```

- Card treatment with severity-tinted background:
  - Critical: faint red wash
  - Notable: faint amber wash
  - Informational: neutral (same as today)
- Left accent bar (4px, severity-colored)
- One-line finding always visible
- Action buttons visible even when collapsed
- Two-level expansion (see Section 5)
- Click card body → navigate to clause in document

**Tier 3 — Pre-signing alerts (inline)**

```
🔴  Schedule B                               ALERT · Missing exhibit
    Referenced in §12 but not attached.
```

- Placed in document order (where the reference appears), not at the bottom
- Distinct visual treatment (not a finding card — more like a warning banner row)
- Not dismissable — these are factual observations about the document

#### Filter Toggle

A toggle at the top of the clause list: **"Show OK clauses"** (on by default).

- **On:** Full walkthrough — all clauses visible, acceptable as compact rows.
- **Off:** Only findings and alerts show (similar to v1, but in document order).

The toggle lets the user build context on first review (toggle on), then focus on remaining issues (toggle off).

#### Empty States

- **All acceptable, no findings:** Centered success state with green checkmark. "All clauses reviewed and found acceptable. No issues detected."
- **All findings handled (applied/accepted/dismissed):** "All issues resolved ✓" with option to re-analyze.

---

### 3. Progress Tracking

#### Sticky Summary Header

The summary bar becomes sticky (pinned to top of panel scroll area) and adds an **issues remaining** counter:

```
┌────────────────────────────────────────────┐
│  Master Services Agreement    Medium risk   │
│  3 issues remaining                         │
│  ▾ Executive summary...                     │
├────────────────────────────────────────────┤
│  [clause list scrolls below]               │
```

- **"X issues remaining"** counts findings that are NOT applied, accepted, or dismissed.
- Updates live as the user works through findings.
- When it hits 0: "All issues resolved ✓" replaces the count (green text).

#### In-Document Margin Indicators

After AI review runs, small colored indicators appear in the editor's left margin, next to each analyzed paragraph:

| State | Indicator | Color |
|---|---|---|
| Acceptable | Small dot `●` | Green (muted) |
| Finding (unresolved) | Dot with severity color | Red (critical) / Amber (notable) / Gray (info) |
| Finding (resolved) | Checkmark `✓` | Green |
| Not analyzed | No indicator | — |

**Behavior:**
- **Always visible** once AI review has run (persists across tab switches, panel close/open)
- **Cleared** on re-analysis (fresh indicators computed from new results)
- **Clickable** — clicking a margin indicator scrolls the panel to that clause's row/card
- Uses the existing anchor map — each `¶N` maps to a paragraph position. No new data needed.

**Implementation note:** These render as a Tiptap decoration (ProseMirror `Decoration.widget`), not as DOM overlays. They participate in the editor's layout and scroll naturally.

---

### 4. Accept Risk Action

A new finding action alongside Apply and Dismiss.

| Action | Meaning | Visual | Persistence |
|---|---|---|---|
| **Apply fix** | Insert AI's suggested language as a tracked change | Card shows "✓ Applied", muted opacity | `findingActions` JSONB |
| **Accept risk** | "I've read this, I understand the risk, I'm proceeding" | Card shows "✓ Accepted", muted opacity, optional note visible | `findingActions` JSONB |
| **Dismiss** | "This isn't relevant / AI got it wrong" | Card fades out | `findingActions` JSONB |

#### Accept Risk Flow

1. User clicks **[Accept risk]** on a finding card.
2. Card immediately transitions to "accepted" state (muted, shows "✓ Accepted").
3. An optional inline text input appears below the accepted badge: "Add a note (optional)..."
4. If the user types a note and clicks away (or presses Enter), it's saved.
5. If the user ignores the note field, the acceptance is recorded without a note.
6. Notes are visible on the accepted card (collapsed, one-line preview).

#### Data Model

The `findingActions` JSONB column on `contract_ai_analyses` expands:

```typescript
// Current
{ "¶13": "dismissed", "¶15": "applied" }

// New
{
  "¶13": { "action": "dismissed" },
  "¶15": { "action": "applied" },
  "¶7":  { "action": "accepted_risk", "note": "Already negotiated in side letter" },
  "¶22": { "action": "accepted_risk" }  // no note
}
```

Backward compatible — migration transforms string values to `{ action: string }` objects.

---

### 5. Two-Level Finding Disclosure

Finding cards have two expansion levels instead of one.

#### Level 1 — Quick View (first expand click, or default for critical)

Shows what most users need to make a decision:
- **Rationale** (why it matters — 2-3 sentences)
- **Current language** (red-tinted quote block)
- **Suggested language** (green-tinted quote block)
- **Action buttons** (Apply fix / Accept risk / Dismiss / Go to)

#### Level 2 — Full Context (click "More context" link)

Additional detail for users who want the full picture:
- **Market standard** (what's normal for this contract type)
- **Negotiability badge** (high / medium / low / none)
- **Fallback language** (compromise position — amber-tinted quote block)

#### Why Two Levels

The v1 expanded card shows ALL fields at once (rationale + market standard + negotiability + current + suggested + fallback + actions). That's 6-7 sections in one card. Most users only need the rationale + suggested fix to decide. Market standard and negotiability are "nice to have" context — valuable for complex negotiations, noise for quick reviews.

---

### 6. Visual Hierarchy Improvements

Beyond the three-tier walkthrough, specific visual changes:

#### Summary Header

- **Sticky position** (pinned to top of scroll area)
- **Distinct background:** `bg-white` with subtle bottom shadow, clearly separated from the clause list
- **Contract type + risk badge + issues remaining** on one line
- **Executive summary** collapsible (default: expanded on first visit, collapsed on return)

#### Finding Cards

- **Severity-tinted card background** (not just the badge):
  - Critical: `bg-[oklch(0.98_0.015_25)]` (barely-there red wash)
  - Notable: `bg-[oklch(0.98_0.01_70)]` (barely-there amber wash)
  - Informational: transparent (no wash)
- **4px left accent bar** (up from 3px) with severity color
- **Clause name** in the header instead of `(¶13)` — anchor IDs are internal plumbing

#### Acceptable Rows

- **No card treatment** — just a list row on the panel background
- **Muted green** for the check icon (not vibrant — these are "all clear" signals, not celebrations)
- **One text size** (`text-[13px]`) — both clause name and summary on one line

---

## Finding Lifecycle (Updated)

| State | Trigger | UI | Counter Impact |
|---|---|---|---|
| **Active** | Analysis complete | Card visible, actions available | Counts toward "issues remaining" |
| **Applied** | User clicks Apply fix | Card shows "✓ Applied", muted, collapsed | Decrements counter |
| **Accepted** | User clicks Accept risk | Card shows "✓ Accepted", muted, optional note | Decrements counter |
| **Dismissed** | User clicks Dismiss | Card fades out (animation), removed from list | Decrements counter |
| **Stale** | Document edited post-analysis | Stale banner on summary header, "Re-analyze" button | No change (still counts) |
| **Expired** | Re-analysis produces new results | Old results replaced, counter resets | Full reset |

---

## UX Flows

### Flow 1: First-Time Contract Upload

```
1. User clicks "Upload .docx" on dashboard
2. NewContractDialog: enter title + optional type
3. File picker → upload → parsing
4. Post-upload party confirmation step:
   - "We found two parties: [Wise] and [BlackRock]"
   - "Identifying your party helps AI review frame findings from your perspective."
   - Auto-selects based on org name match
   - [Confirm & Open →]
5. Navigate to editor with contract loaded
6. First-time hint: pulse ring on AI button + popover
7. User clicks AI button → panel opens on AI Review tab
8. Idle state: "Run AI Review" CTA
9. Click → loading state → results
10. Walkthrough appears: sticky header + clause list in document order
11. User works through findings (apply / accept risk / dismiss)
12. Counter hits 0 → "All issues resolved ✓"
```

### Flow 2: Return Visit (Cached Results)

```
1. User opens contract (results cached from previous session)
2. Panel loads with cached results immediately
3. Previous finding actions (applied/accepted/dismissed) are restored
4. If document changed → stale banner + "Re-analyze" button
5. Margin indicators visible in editor immediately
```

### Flow 3: Blank Contract (No Upload)

```
1. User creates blank contract → types or pastes content
2. Clicks AI button → panel opens
3. Party not set → small popover before analysis:
   "Which party are you reviewing as?"
   [text input] + [detected suggestions if possible]
4. Confirm → analysis runs
5. Normal walkthrough flow
```

---

## Metrics

### Updated from v1

| Metric | v1 Target | v2 Target | Why Higher |
|---|---|---|---|
| AI Review activation rate | >40% | >50% | Party context + guided UX makes it more useful |
| Average findings interacted with | >3 | >6 | Walkthrough encourages reviewing all findings, not just top 3 |
| Apply rate (critical/notable) | >30% | >35% | "Accept risk" captures intent that was previously Dismiss |
| Return usage | >60% | >70% | Better UX = more repeat usage |

### New Metrics

| Metric | Target |
|---|---|
| Accept risk rate (% of findings accepted vs dismissed) | Track — no target yet (new action) |
| Notes added per accept risk | Track — understand if optional notes get used |
| Filter toggle usage (% of sessions that toggle OK clauses off) | Track — validates the toggle decision |
| Time to first interaction (analysis complete → first action) | <30s (walkthrough should orient the user fast) |
| Completion rate (all findings resolved in one session) | >40% |
| Margin indicator click rate | Track — validates in-document nav value |

---

## Out of Scope (v2)

- Clause focus mode / cross-tab surfacing (v1.1 in parent PRD — still deferred)
- Keyboard shortcuts for finding navigation (future — J/K, A/D/R)
- Inline diff view (current vs suggested side-by-side — future)
- Batch operations (dismiss all informational — future)
- Party detection from OOXML metadata (author/company fields — future optimization)
- Editable party names post-upload (contract settings page — future)
- SSE streaming of findings (future optimization)
- Negotiation memory integration (Phase 7b)

---

## Version Roadmap (Updated)

| Version | Features |
|---|---|
| **v1.0** ✅ | Core analysis, AI Review tab, finding cards, Apply flow, paragraph anchors, bidirectional nav |
| **v2.0** (this PRD) | Guided walkthrough, party detection, accept risk, progress tracking, margin indicators, visual hierarchy |
| **v2.1** | Keyboard shortcuts, inline diff view, batch operations |
| **v3.0** | Clause focus mode, suggestion outcome tracking, memory engine integration |
