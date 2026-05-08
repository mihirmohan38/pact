# AI Delta Review — PRD

**Feature:** Incremental contract analysis scoped to changes since a user-defined baseline
**Version:** v2.5 (builds on AI Review v1.0 + v2 phases 1–2)
**Status:** Spec complete — not started
**Date:** 2026-03-18
**Dependencies:** AI Review v1.0 (done), v2 phases 1–2 (done), docx importer author extraction (exists)

---

## Problem

After sending a contract to a counterparty, the document comes back with their edits — redlines, comments, possibly new clauses. Today, the only option is to re-run a **full AI review**, which:

1. **Re-surfaces old findings** the user already triaged, wasting time re-dismissing them.
2. **Buries counterparty changes** in a flat severity-sorted list alongside unchanged clauses.
3. **Provides no attribution** — the AI doesn't distinguish "your team added this" from "the counterparty added this."
4. **Overwrites the previous analysis**, destroying the historical record of what was flagged and acted on at each stage of negotiation.

Lawyers don't re-read the whole contract when markup comes back. They focus on what changed. Our AI should work the same way.

---

## Vision

A user uploads a redlined contract (or receives counterparty edits in-app). Pact:

1. **Detects authors** from tracked changes and comments, prompting the user to classify unknown authors as "your team" or "counterparty."
2. **Offers a delta review** — the AI reads the full contract for context but produces findings only about changes after a user-selected date.
3. **Badges counterparty changes** on the right-side annotation bubbles with a risk dot and one-line summary, linking to the corresponding left-margin spine segment.
4. **Preserves every analysis** in an append-only history, accessible via a dropdown in the AI Review panel.

The result: instead of "here are 15 findings about the whole contract," the user sees "here are 3 things the counterparty changed that you need to worry about."

---

## Users

| Persona | Need |
|---|---|
| **In-house counsel (primary)** | "I sent this MSA to Acme's lawyers. They sent it back with 8 redlines. I need to know which ones are risky before our call tomorrow." |
| **Paralegal / contract manager** | "I need to triage 12 incoming redlined contracts this week. Show me what changed, not what I already reviewed." |
| **Outside counsel** | "My client forwarded the counterparty's markup. I need to quickly assess their positions." |

---

## Entry Points

### 1. Upload onboarding — party classification + review intent (new steps)

After uploading a `.docx` with tracked changes or comments, two new onboarding steps:

**Step A: Party classification** — "We found changes by these people. Who are they?"
- Authors already in the user's org are auto-classified as "Your team."
- Unknown authors are listed with a toggle: `[Counterparty | Your team]`.
- **Skippable** — user can proceed without classifying. Delta review nudges them to classify before running.
- Classification stored per-contract as a `partyMap` on the contract record.

**Step B: Review intent** — "Have you already reviewed this contract?"
- **"Yes — just review the changes"** → Reveals a round timeline selector showing detected review rounds (see below). User picks which round to review since. This captures the baseline date so the first delta review can run immediately with no further configuration.
- **"No — review the full contract"** → Sets default review mode to full. Standard full review on first click.
- Stored per-contract as `reviewIntent` (`'delta'` or `'full'`) and `initialBaselineDate` (the selected round's end date). Only affects the **default** — user can always switch at review time.
- **Skippable** — defaults to full review if skipped (safer to over-analyze than under-analyze).

**Round detection algorithm:**
Using timestamps and party classification from the tracked changes, we detect "review rounds" — clusters of consecutive changes by the same party:

1. Sort all tracked changes and comments by `w:date` timestamp.
2. Tag each with party using the `partyMap` from Step A.
3. Walk chronologically — group consecutive same-party changes into rounds.
4. When the party switches (your team → counterparty or vice versa), start a new round.
5. Offer the end timestamp of each "your team" round as a suggested baseline date.

**If clean rounds can't be detected** (interleaved edits from both parties on the same day, single author, no partyMap configured), the timeline selector is replaced with a recommendation: "Changes from both sides overlap. We recommend a full review." The "Yes" radio option is still available, but the date picker falls back to manual entry with no suggested dates.

**Why this matters:** The presence of redlines doesn't tell us whether the user has already reviewed the base contract. Two people can upload the same redlined .docx and need different things:
- Lawyer who drafted the original and got counterparty markup back → delta review
- Lawyer receiving a contract for the first time that happens to have internal redlines → full review

**Author detection source:** `w:author` attributes on `w:ins`/`w:del` elements and `word/comments.xml` entries in the uploaded `.docx`. This is the only reliable source — we don't have sharing-based detection yet.

**Future trigger:** When Phase 5 sharing is fully wired, the party classification step can also be triggered when a new collaborator joins (e.g., via invite). The `partyMap` is the single source of truth regardless of trigger.

### 2. AI Review button — smart default

The default review mode is determined by the upload onboarding `reviewIntent` (or by history):

| State | Default action | Secondary action |
|---|---|---|
| **reviewIntent = 'delta'**, partyMap configured | "Review counterparty changes" | "Run full review instead" |
| **reviewIntent = 'delta'**, no partyMap | "Review changes" + date picker | "Run full review instead" |
| **reviewIntent = 'full'** or skipped | "Review contract" (full review) | "Review changes only" (after first full review completes) |
| **History exists** (any intent) | "Review changes" (delta, since last review) | "Run full review" |

### 3. History dropdown — in AI Review panel

A dropdown selector at the top of the AI Review panel lists all past analyses:

```
[v] Mar 15 — Delta review (3 findings)
    Mar 10 — Full review (12 findings)
    Feb 28 — Full review (9 findings)
```

Selecting a historical entry shows that analysis's findings in **read-only mode** with frozen action states (dismissed/applied badges visible but not interactive).

---

## Feature Set

### F1: Append-only analysis history

**Current behavior:** Each analysis overwrites the previous one (unique constraint on `contractId + docVersion + feature + party`).

**New behavior:** Every analysis is stored as a separate row. No overwrites. Each row is self-contained — it stores its own complete findings, finding actions, and metadata.

**Data model changes:**
- Add `analysisType` column: `"full"` or `"delta"`.
- Add `baselineDate` column: nullable timestamp. Null for full reviews, set for delta reviews.
- Add `changeSummary` column: JSONB with `{ redlinesAdded, commentsAdded, wordsChanged }`.
- Drop or relax the unique constraint to allow multiple analyses per (contractId, feature, party).
- Add `partyMap` JSONB column on the `contracts` table for author classification.

### F2: Party detection and classification

**On docx upload:**
1. Extract all unique `w:author` values from tracked changes and comments.
2. Match against org members by display name (exact match first, then fuzzy/regex).
3. Auto-classify matches as "Your team."
4. Present unclassified authors in the onboarding flow for manual classification.

**Storage:** `partyMap` on the contract record:
```json
{
  "Jane Smith": "counterparty",
  "Bob Lee": "counterparty",
  "Mihir Patel": "internal"
}
```

**Edge cases:**
- Same person with slightly different names across tracked changes (e.g., "Jane Smith" vs "J. Smith") — group by email if available, otherwise list separately.
- No tracked changes in the docx — skip the classification step entirely.
- User reclassifies later — update `partyMap`, does not retroactively change past analyses.

### F3: Delta review — scoped analysis

**Two filter dimensions:** Delta reviews support filtering by **party**, **time**, or **both**. Smart defaults change per context:

| Context | Primary filter | Secondary filter | Default behavior |
|---|---|---|---|
| **First review after upload** (partyMap configured) | Party: counterparty | Time: optional date picker | "Review counterparty changes" — user already knows their own contract |
| **First review after upload** (no partyMap) | Time: user picks date | Party: not available | Standard time-based delta |
| **Subsequent review** (history exists) | Time: since last review | Party: optional filter | "Review changes since {date}" with optional party scope |
| **No history, no partyMap** | — | — | Full review (current behavior) |

**Prompt behavior:**
- AI receives the **full contract** markdown (unchanged from current extraction).
- Additional context block specifies the active filters:
  - Party filter: "Focus your analysis on changes made by [counterparty authors]. The user's own changes have already been reviewed."
  - Time filter: "Focus your analysis on changes made after [baseline date]. Changes before this date have already been reviewed and accepted."
  - Both: "Focus your analysis on changes made by [counterparty authors] after [baseline date]."
- AI is instructed to produce findings **only** for changes matching the active filters.
- **Interaction effects** — if a filtered change makes an unfiltered clause newly risky, flag it with explicit "this change at ¶N affects the existing clause at ¶M" cross-referencing.

**Why party-first on upload:** When you upload a redlined .docx, you already know your own contract — you wrote it. The counterparty's tracked changes are the entire reason for the review. Defaulting to "review counterparty changes" matches how lawyers actually work: "what did they change, and should I be worried?"

**Baseline selection (when time filter is active):**
- User picks a date/time via a date picker in the delta review trigger UI.
- Default suggestion: timestamp of the most recent completed analysis (convenience hint, not enforced).
- `.docx` tracked changes preserve their original `w:date` timestamps from Word/Google Docs, so date-based filtering works correctly even on first upload.

**Change summary header:**
Computed before sending to Claude (from DB timestamps and partyMap on redlines and comments):
```
Party-scoped:
  Counterparty changes: 4 redlines · 2 comments · ~350 words changed

Time-scoped:
  Changes since Jan 4: 4 redlines · 2 comments · ~350 words changed

Both:
  Counterparty changes since Jan 4: 3 redlines · 1 comment · ~200 words changed
```
Displayed at the top of the findings panel for the delta review.

### F4: Right-side triage badges

For redlines and comments attributed to counterparty authors (via `partyMap`):

- **Counterparty label:** Subtle badge on the annotation bubble showing author name + "Counterparty."
- **Risk dot:** If a delta review finding references this specific redline/comment, show a colored risk dot (red/amber/green based on severity).
- **One-line summary:** The finding's `finding` field (one sentence) displayed below the redline text.
- **"View analysis →" link:** Scrolls to the corresponding clause and activates its left-margin spine segment, opening the AIAnalysisBubble (focus mode) with full finding details, rationale, and actions.

**Linking mechanism:** Delta review findings reference specific redline/comment `markId`s (not just paragraph anchors). The extraction layer already includes `markId` in redline/comment metadata — we extend the finding schema to optionally include a `linkedMarkId` for direct bubble-to-finding mapping.

### F5: History navigation

- **Dropdown selector** at the top of the AI Review panel.
- Each entry shows: date, review type (full/delta), finding count.
- **Current analysis** is editable (dismiss, apply, accept risk).
- **Historical analyses** are read-only with frozen action states.
- Action badges shown inline: "Applied Mar 5", "Dismissed Mar 5", "Risk accepted Mar 6."

---

## UX Design

### Upload onboarding — party classification step

```
┌──────────────────────────────────────┐
│ Step 2 of 4: Who made these changes? │
│                                      │
│ We found tracked changes and         │
│ comments from these people:          │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ Jane Smith                       │ │
│ │ [██ Counterparty | Your team ]   │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ Bob Lee                          │ │
│ │ [██ Counterparty | Your team ]   │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ Mihir Patel (Your org) ✓        │ │
│ │ Auto-classified as Your team     │ │
│ └──────────────────────────────────┘ │
│                                      │
│ [Continue]            [Skip for now] │
└──────────────────────────────────────┘
```

### Upload onboarding — review intent step

```
Initial state:
┌──────────────────────────────────────┐
│ Step 3 of 4: How should we review?   │
│                                      │
│ Have you already reviewed this       │
│ contract?                            │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ ○ Yes — just review the changes  │ │
│ │   We'll focus on what changed.   │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ ○ No — review the full contract  │ │
│ │   We'll analyze everything from  │ │
│ │   scratch.                       │ │
│ └──────────────────────────────────┘ │
│                                      │
│ [Continue]            [Skip for now] │
│                                      │
│ you can always switch later          │
└──────────────────────────────────────┘

After selecting "Yes" (clean rounds detected):
┌──────────────────────────────────────┐
│ Step 3 of 4: How should we review?   │
│                                      │
│ Have you already reviewed this       │
│ contract?                            │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ ● Yes — just review the changes  │ │
│ │                                  │ │
│ │   Review changes after:          │ │
│ │   ┌────────────────────────────┐ │ │
│ │   │ ○ Jan 1–3 · Your team     │ │ │
│ │   │   8 redlines · 3 comments  │ │ │
│ │   │                            │ │ │
│ │   │   Jan 8–10 · Counterparty │ │ │
│ │   │   5 redlines · 2 comments  │ │ │
│ │   │                            │ │ │
│ │   │ ● Jan 15–16 · Your team   │ │ │
│ │   │   3 redlines · 1 comment   │ │ │
│ │   │                            │ │ │
│ │   │   Jan 20–22 · Counterparty│ │ │
│ │   │   4 redlines              │ │ │
│ │   └────────────────────────────┘ │ │
│ │   ↑ review changes after Jan 16  │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ ○ No — review the full contract  │ │
│ └──────────────────────────────────┘ │
│                                      │
│ [Continue]            [Skip for now] │
│                                      │
│ you can always switch later          │
└──────────────────────────────────────┘

After selecting "Yes" (messy data — no clean rounds):
┌──────────────────────────────────────┐
│ Step 3 of 4: How should we review?   │
│                                      │
│ Have you already reviewed this       │
│ contract?                            │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ ● Yes — just review the changes  │ │
│ │                                  │ │
│ │   ┌────────────────────────────┐ │ │
│ │   │ Changes from both sides    │ │ │
│ │   │ overlap. We recommend a    │ │ │
│ │   │ full review.               │ │ │
│ │   └────────────────────────────┘ │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ ○ No — review the full contract  │ │
│ │   (recommended)                  │ │
│ └──────────────────────────────────┘ │
│                                      │
│ [Continue]            [Skip for now] │
└──────────────────────────────────────┘
```

### AI Review button — smart default

```
First review, no partyMap, no history:
┌─────────────────────┐
│ ✦ Review contract    │
└─────────────────────┘

First review after upload (partyMap configured):
┌────────────────────────────────────────┐
│ ✦ Review counterparty changes     [▾] │
│ ────────────────────────────────────── │
│   Counterparty: Jane Smith, Bob Lee   │
│   Since: [optional date picker     ▾] │
│   Run full review instead             │
└────────────────────────────────────────┘

Subsequent reviews (history exists):
┌────────────────────────────────────────┐
│ ✦ Review changes                  [▾] │
│ ────────────────────────────────────── │
│   Since: [Jan 4, 2026             ▾] │
│   By: [All ▾] / [Counterparty ▾]     │
│   Run full review instead             │
└────────────────────────────────────────┘
```

### Delta review — left-margin spine + AIAnalysisBubble

Delta review findings appear as **colored segments on the left-margin spine** (same as v2 design — a continuous vertical line running along the document edge). Each clause gets a segment color-coded by severity. Clicking a segment opens the **AIAnalysisBubble** floating card.

```
Spine   Document                        AIAnalysisBubble (on click):
│                                       ┌──────────────────────────────────┐
│ sage  [¶3]  paragraph text...        │                                  │
│ sage  [¶4]  paragraph text...        │                                  │
│ sage  [¶5]  paragraph text...        │                                  │
│ sage  [¶6]  paragraph text...        │                                  │
█ red   [¶7]  The total aggregate ←──  │ 🔴 Critical · Jane (Counterparty)│
█ red          liability shall not      │ Removed sole remedy clause       │
│              exceed...                │ ¶7 · Limitation of Liability     │
│ sage  [¶8]  paragraph text...        │                                  │
│ sage  [¶9]  paragraph text...        │ Rationale: Removing the sole     │
│                                       │ remedy clause exposes you to     │
█ amber [¶14] Force majeure shall...   │ uncapped liability...            │
│                                       │                                  │
│ sage  [¶15] paragraph text...        │ [Apply] [Dismiss] [Accept risk] │
│                                       └──────────────────────────────────┘
```

The spine is a scannable "health thermometer" — sage (acceptable) segments are barely visible (2px, 60% opacity), while critical/notable segments pop (3px, saturated color + pulse animation on first load).

### AI Review dashboard (right-side annotations area)

The history dropdown, change summary, and finding list live in the right-side annotations area under the AI Review tab. This is the dashboard view — an overview of all findings with history navigation.

```
┌──────────────────────────────────────┐
│ AI Review      [v Mar 15 delta  ▾]   │
│ ──────────────────────────────────── │
│ Counterparty changes since Jan 16:   │
│   4 redlines · ~180 words changed    │
│ ──────────────────────────────────── │
│ 3 findings:                          │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ 🔴 Removed sole remedy clause   │ │
│ │ ¶7 · Jane (Counterparty)        │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ 🟠 Broadened force majeure      │ │
│ │ ¶14 · Bob (Counterparty)        │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ─── History ──────────────────────── │
│ ▾ dropdown:                          │
│   Mar 15 — Delta review (3)         │
│   Jan 4  — Full review (12)         │
│   Dec 20 — Full review (9)          │
└──────────────────────────────────────┘
```

Clicking a finding in the dashboard scrolls the editor to that clause and activates the corresponding spine segment, opening the AIAnalysisBubble.

### Historical review — read-only (in dashboard)

```
┌──────────────────────────────────────┐
│ AI Review      [v Jan 4 full    ▾]   │
│ ──────────────────────────────────── │
│ Viewing review from Jan 4.           │
│ Actions are read-only.               │
│ ──────────────────────────────────── │
│ 12 findings:                         │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ 🔴 Missing NDA clause           │ │
│ │ ¶3 · Applied Jan 5               │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ 🟠 Weak liability cap            │ │
│ │ ¶7 · Dismissed Jan 5             │ │
│ └──────────────────────────────────┘ │
│                                      │
│ ... 10 more findings                 │
└──────────────────────────────────────┘
```

### Right-side annotation bubble with triage badge

```
┌──────────────────────────────┐
│ Jane Smith · Counterparty    │
│ ─────────────────────────── │
│ Deleted: "The total          │
│ aggregate liability shall    │
│ not exceed..."               │
│                              │
│ 🔴 Removes liability cap     │
│    View analysis →           │
│                              │
│ [Accept] [Reject]            │
└──────────────────────────────┘
```

---

## Design Compliance

**Governing documents:** `apps/web/DESIGN.md` (visual rules) and `docs/voice-and-tone.md` (copy rules). Every component below must be validated against both before implementation. No exceptions.

### Component-to-design-system mapping

| Component | Personality level | DESIGN.md section | Voice tone | Key constraints |
|---|---|---|---|---|
| **PartyClassificationStep** (onboarding modal) | HIGH | Modals (`bg-white rounded-2xl shadow-warm-xl max-w-[420px] p-6`), Buttons (primary + ghost), Inputs | Guidance (patient, encouraging) | Caveat allowed for hint text. Segmented toggle for party selection: coral fill for counterparty, primary green for your team. Max two text tiers per author row. |
| **ReviewIntentStep** (onboarding modal) | HIGH | Modals (same as above), Inputs (date picker follows input spec: `border border-border-default rounded-lg px-3 py-2.5 text-[15px]`, focus: `border-primary ring-[3px] ring-primary/10`) | Guidance | Caveat for "you can always switch later" hint. Radio options use ring highlight on selection (NOT `bg-primary/5` — anti-pattern #4). |
| **Round timeline** (inside ReviewIntentStep) | HIGH | No direct precedent — custom component. Uses: status dots (8px, DESIGN.md badges), text hierarchy (primary for your-team labels, secondary for counterparty labels, tertiary for stats), border-default for container. | Guidance | Your-team rounds: selectable, primary green radio. Counterparty rounds: display-only, coral dot. JetBrains Mono for dates and counts. |
| **Messy data banner** (inside ReviewIntentStep) | HIGH | Toast notifications pattern (4px left accent bar + content). Gold variant: `bg-gold-light` bg, `4px solid gold` left accent, `text-[#92680B]` text. | Caution (direct, clear, empathetic) | "Changes from both sides overlap. We recommend a full review." — no alarm, no jargon. |
| **DeltaReviewTrigger** (smart button) | MINIMAL | Buttons (primary spec for main action, ghost spec for "Run full review instead"), Inputs (date picker). | Neutral | Labels: "Review counterparty changes" / "Review changes" / "Review contract" — verbs the user wants (Rule 1). No exclamation marks. |
| **PartyMap nudge banner** (on DeltaReviewTrigger) | LOW | Toast pattern (gold variant, same as messy data banner) | Guidance | "Classify authors for better results" — helpful, not pushy. |
| **AnalysisHistoryDropdown** | LOW | Card spec for dropdown container (`bg-surface border border-border-default rounded-xl shadow-warm-lg`). | Neutral | AI badge for type label (`bg-lavender-light text-[#7C78B8]` — DESIGN.md AI badge spec). JetBrains Mono for dates and finding counts. Lavender-light for selected entry (AI context). |
| **Change summary header** | LOW | No card — inline block. Uses `bg-lavender-light rounded-lg` (AI context). | Neutral | JetBrains Mono for numbers. "Counterparty changes since Jan 16" — crisp, no filler. Separators (·) in tertiary text. |
| **Historical view banner** | LOW | Toast pattern (gold variant: `bg-gold-light`, 4px gold left accent) | Caution | "Viewing review from Jan 4. Actions are read-only." — direct, not alarming. |
| **Frozen action badges** | LOW | Badge spec. Applied: `bg-sage-light` + sage checkmark. Dismissed: `bg-paper` + tertiary x-circle. Risk accepted: `bg-gold-light` + gold shield. | Neutral | "Applied Mar 5" / "Dismissed Mar 5" — past tense, no "successfully" (Rule 3). Date format: "Mar 5" per voice guide numbers section. |
| **Triage badge on AnnotationCard** | MINIMAL | Extends existing AnnotationCard. Risk dot: 8px colored circle (coral/gold/sage per DESIGN.md status dots). Divider: `border-t border-border-subtle`. | Neutral | One-line summary in text-sm text-secondary. "View analysis →" as ghost link (text-xs text-primary, underline on hover). Color is never the only indicator — always paired with text (Accessibility rule). |
| **Counterparty label on AnnotationCard** | MINIMAL | Eyebrow spec (`text-[11px] font-medium uppercase tracking-[0.1em]`). | Neutral | Uses tertiary text color, not primary. "COUNTERPARTY" as eyebrow — subtle attribution, not commanding. |
| **Spine segments** (existing ClauseIndicators) | MINIMAL | Already implemented in v2. No changes to spine itself. | N/A | Delta review findings use the same severity-to-color mapping already in `globals.css` (lines 872–950). |
| **AIAnalysisBubble** (existing) | LOW | Already implemented in v2. Extend with counterparty attribution. | Neutral | Add "Jane (Counterparty)" label using eyebrow spec. Same finding card layout — no structural changes. |

### Copy validation checklist

All copy validated against `docs/voice-and-tone.md`:

| Copy | Three-column test | Tone |
|---|---|---|
| "Who made these changes?" | Corporate: "Identify document contributors" / **Pact: "Who made these changes?"** / Too far: "Let's figure out who's been messing with your contract!" | Guidance |
| "Have you already reviewed this contract?" | Corporate: "Select analysis scope" / **Pact: "Have you already reviewed this contract?"** / Too far: "Already seen this bad boy?" | Guidance |
| "Review counterparty changes" | Corporate: "Execute incremental analysis" / **Pact: "Review counterparty changes"** / Too far: "See what they did!" | Neutral |
| "Run full review instead" | Corporate: "Switch to comprehensive analysis mode" / **Pact: "Run full review instead"** / Too far: "Go all in!" | Neutral |
| "Changes from both sides overlap. We recommend a full review." | Corporate: "Interleaved modifications detected. Full analysis recommended." / **Pact: "Changes from both sides overlap. We recommend a full review."** / Too far: "Whoa, it's a mess in here! Better do the whole thing." | Caution |
| "Viewing review from Jan 4. Actions are read-only." | Corporate: "Historical analysis view. Modification disabled." / **Pact: "Viewing review from Jan 4. Actions are read-only."** / Too far: "Time travel mode! Can't touch anything though." | Caution |
| "Classify authors for better results" | Corporate: "Author classification required for optimal analysis" / **Pact: "Classify authors for better results"** / Too far: "Tell us who's who so the AI can work its magic!" | Guidance |

### Pact dictionary compliance

| Must use | Must NOT use | Context |
|---|---|---|
| "Review" | ~~Analyze~~ | Button labels, headings |
| "Finding" | ~~Issue, Alert~~ | Finding cards, counts |
| "Counterparty" | ~~Other side, Opposing party~~ | Labels, attribution |
| "Your team" | ~~Internal~~ (in UI copy) | Toggle labels, hints |
| "Redline" | ~~Tracked change~~ | Change summary counts |
| "Contract" | ~~Document~~ | All references |
| "Party" | ~~Side~~ | Classification labels |

### Anti-pattern checklist

Before shipping each component, verify:

- [ ] No gray shadows — all shadows use `rgba(120, 100, 80, a)` (Anti-pattern #1)
- [ ] No `bg-primary/5` or `bg-primary/10` tint backgrounds (Anti-pattern #4)
- [ ] No card-in-card nesting (Anti-pattern #3, triage badge is inline — not a nested card)
- [ ] Max two text tiers per component, three in exceptional cases (Anti-pattern #10)
- [ ] No mascot in editor context (Anti-pattern #7, only in empty states)
- [ ] No Caveat font outside onboarding steps (Anti-pattern #8)
- [ ] Coral only for risk meaning, never decoration (Anti-pattern #9)
- [ ] Lavender only for AI-related elements
- [ ] No "successfully" in confirmation copy (Voice Rule 3)
- [ ] No exclamation marks in product UI (Voice guide)
- [ ] Color never the only indicator — always paired with text or icon (Accessibility rule)
- [ ] All interactive elements have 150ms ease-out hover transitions (DESIGN.md animation)
- [ ] Spring easing on state changes, never linear (Anti-pattern #6)

---

## Edge Cases

| Edge case | Behavior |
|---|---|
| **No changes since baseline** | Show empty state: "No changes found after [date]. Nothing to review." |
| **First review, reviewIntent = 'delta'** | Default to "Review counterparty changes" (party-scoped delta) or "Review changes" (time-scoped). User already told us they've reviewed the base contract. |
| **First review, reviewIntent = 'full' or skipped** | Default to full review. After first full review completes, delta becomes available for subsequent reviews. |
| **First review on a contract created in Pact** | Full review (no tracked changes to scope against). Delta available after subsequent edits. |
| **User changes their mind about review mode** | Always switchable at review time. "Run full review instead" / "Review changes only" links available regardless of onboarding choice. |
| **User skipped party classification** | Delta review shows nudge: "Classify authors for better results." Review still runs but without counterparty attribution on right-side bubbles. |
| **Baseline date is before all changes** | Equivalent to a full review — all changes are "after" the baseline. Show info note. |
| **Baseline date is after all changes** | Same as "no changes since baseline" — empty state. |
| **Counterparty change interacts with pre-baseline clause** | AI flags it as an interaction effect: "This deletion at ¶7 weakens your position in the existing indemnity clause at ¶22." |
| **Author name variants** | "Jane Smith" and "J. Smith" treated as separate authors unless user manually groups them in classification. Future: fuzzy matching. |
| **Re-upload of same contract with new changes** | New upload creates fresh contract. Previous analyses are on the old contract ID. No cross-contract history (per-contract only). |
| **partyMap update after analysis** | Does not retroactively change past analyses. Only affects future reviews. |
| **Very large delta (>50 changes)** | Show change summary but warn: "Large number of changes. Consider running a full review for comprehensive coverage." |
| **Docx with missing `w:date`** | The `w:date` attribute is optional per ECMA-376 spec. If a tracked change or comment has no timestamp, treat it as post-baseline (safer to over-include). Show info note: "Some changes don't have timestamps — they're included in this review." |
| **Docx timestamps are from Word/Docs** | The importer already extracts original `w:date` timestamps (ISO 8601) from OOXML. These reflect when the change was made in Word or Google Docs, not when the file was imported into Pact. Date-based baseline filtering works correctly on first upload. |

---

## Metrics

| Metric | Target |
|---|---|
| **Delta review latency** | <30s for typical delta (5–15 changes) vs ~90s for full review |
| **Finding relevance** | >90% of delta findings reference post-baseline changes (not stale re-flags) |
| **Party classification accuracy** | >95% auto-classification for org members |
| **History adoption** | >30% of users with 2+ reviews access historical analysis within first month |
| **Right-side triage click-through** | >50% of users click "View analysis →" from triage badge |

---

## Roadmap

| Phase | Scope | Depends on |
|---|---|---|
| **v2.5a — Data model** | Append-only analyses, `analysisType`, `baselineDate`, `changeSummary`, `partyMap`. Migration is backwards-compatible. | Nothing — ship early |
| **v2.5b — Party detection** | Author extraction on upload, onboarding classification step, `partyMap` persistence. | v2.5a |
| **v2.5c — Delta prompt + API** | Modified prompt with baseline context, date picker UI, change summary computation. | v2.5a |
| **v2.5d — History UI** | Dropdown selector, read-only historical view, frozen action states. | v2.5a |
| **v2.5e — Right-side triage** | `linkedMarkId` on findings, risk dot + summary on annotation bubbles, "View analysis →" link. | v2.5c + v2.5b |
| **Future — Sharing triggers** | Re-trigger party detection when new collaborators join via Phase 5 sharing. | Phase 5 sharing complete |

---

## Out of Scope (v2.5)

- **Automatic baseline from sharing events** — requires Phase 5 sharing to be wired.
- **Cross-contract author memory** — "Acme is always counterparty." Per-contract only for now.
- **Diff visualization** — showing a visual side-by-side of what changed. This is Phase 6 (snapshots + compare).
- **Finding deduplication across reviews** — matching "same" findings across full and delta reviews. Each review is independent.
- **Streaming delta findings** — SSE streaming for incremental finding delivery. Deferred to general streaming work.
