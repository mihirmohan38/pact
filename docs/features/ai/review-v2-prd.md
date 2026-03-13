# PRD — AI Review v2: Fintech-Focused Guided Contract Review

**Feature:** Guided clause-by-clause review with fintech domain expertise, progressive loading, party awareness, and risk acceptance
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

7. **90+ seconds of dead wait.** The user clicks "Run AI Review" and stares at cycling loading messages for 60-90 seconds. Nothing useful appears until the entire analysis completes. The UI gives zero value during the wait.

8. **Generic MSA prompt.** The system prompt covers basic MSA risk areas but has no awareness of fintech-specific concerns: regulatory obligations, settlement terms, sponsor bank relationships, custody requirements, compliance mandates. A fintech in-house counsel reviewing a prime brokerage agreement gets the same analysis as someone reviewing an IT services contract.

9. **Pre-signing checks bundled with review.** Pre-signing checks (blank fields, missing exhibits, execution status) are fundamentally different from negotiation-focused contract review. They're factual document inspection, not legal analysis. Bundling them in the same call means they can't be separated in timing or UI treatment.

### The Gap

The fundamental problem: v1 is a **findings list** when what users need is a **guided walkthrough**. And the analysis itself lacks the domain depth that fintech users need — the prompt doesn't understand their world.

---

## Vision

**One-click contract review built for fintech** that walks the user through every clause in document order — building context on what's fine, flagging what needs attention, and tracking progress toward a fully-reviewed document. The AI understands fintech-specific risks (regulatory obligations, settlement terms, custody, compliance) and frames everything from the user's party perspective.

The user should feel like they're flipping through a summarized version of the contract. Green clauses build confidence and context. Red/amber clauses demand attention. When they're done, the counter hits zero and they know they've reviewed everything.

**Critically:** the user gets useful content within seconds of upload, not minutes.

### Key Shifts from v1

| v1 (Current) | v2 (Proposed) |
|---|---|
| Grouped by severity | Ordered by document position |
| Acceptable clauses hidden at bottom | Inline as compact green rows |
| Pre-signing alerts bundled in review | Separate manual call, inline at document position |
| Generic MSA prompt | Fintech-focused (wealth, crypto, payments, BaaS) |
| Nothing until full analysis completes | Quick scan on upload → instant summary, deep review loads progressively |
| "Dismiss" only | "Apply fix" + "Accept risk" + "Dismiss" |
| No progress indicator | `X issues remaining` counter |
| No party context | Party detected at upload, framed in findings |
| Uniform card treatment | Three visual tiers (summary / acceptable / findings) |
| Single expand level | Two-level disclosure (detail → more context) |
| No in-document indicators | Editor margin dots showing review status |
| Obligations not surfaced | Obligations highlighted within findings when notable |
| No aggregate exposure view | Executive summary includes liability exposure paragraph |

---

## Users

Same as parent PRD (`docs/features/ai/contract-review-prd.md`):
- **Primary:** In-house counsel at growth-stage fintech companies (1–5 person legal teams)
- **Secondary:** Business stakeholders who review/approve contracts but aren't lawyers
- **Tertiary:** SMB fintech founders acting as their own legal team

**User context for this version:** The primary dogfood user is reviewing contracts at a listed fintech, receiving documents from counterparties like banks, payment processors, and custodians. The user wants to build context fast, identify the 3-5 clauses that actually matter, and resolve them — not read every line.

**Fintech verticals served:**
- **Payments** — processor agreements, scheme compliance, sponsor bank/BaaS relationships
- **Wealth management** — prime brokerage, custody, fund administration
- **Digital assets / crypto** — custody, staking, exchange partnerships, licensing

---

## Feature Set

### 1. Party Detection + Quick Scan on Upload

**Problem:** The user uploads a contract and gets nothing until they manually trigger AI Review, which takes 60-90 seconds. That's two dead waits: upload → editor (no context), then AI Review click → results (90s). The AI also doesn't know which party the user is.

**Solution:** Two-tier party detection at upload time (instant regex, Haiku fallback), plus a background quick scan for metadata. By the time the editor loads, the contract page already has party context and high-level orientation.

#### Party Detection — Two Tiers

**Tier 1: Regex extraction (~0ms)**

Server-side, during import processing. Extract the first ~1000 chars of plain text from the Tiptap JSON. Regex for common preamble patterns:

- `between\s+(.+?)\s*\(.*?\)\s*and\s+(.+?)\s*\(`
- `by and between\s+(.+?)\s*and\s+(.+?)`
- `PARTIES:` section parsing

Fuzzy-match each extracted party name against `organization.name`. The match is the user's party; the other is the counterparty.

**Tier 2: Haiku quick scan fallback (~3-5s)**

If regex fails (no match, or only finds generic defined terms like "Client", "Service Provider", "the Company"), fire the full quick scan. The quick scan sees more context and can resolve generic defined terms to actual company names if they appear elsewhere in the text.

The quick scan extracts everything in one call:

| Field | Example | Purpose |
|---|---|---|
| Party names + defined terms | "Wise Payments Ltd" = "Client", "BlackRock" = "Provider" | Party detection, AI prompt framing |
| `suggestedUserPartyIndex` | `0` | Pre-select user's party (fuzzy match against org name, verified server-side) |
| Contract type (AI-detected) | "Prime Brokerage Agreement" | More reliable than user dropdown, feeds into prompt |
| Overall risk level | Medium | Risk badge in editor chrome |
| Executive summary | 3-5 bullet points | Instant orientation when AI Review tab opens |
| Top 3 red flag headlines | "Uncapped liability for IP infringement..." | Preview before deep analysis |

**Tier 3: Total failure**

Store null. User can set parties manually. AI review works without it (uses generic "Your organization" / "The other party").

#### Upload Flow

1. User uploads `.docx` via `NewContractDialog`
2. `DocxImporter.import(buffer)` runs → Tiptap JSON
3. **Immediately:** Server-side regex extracts party names from first ~1000 chars
4. Import response returns (~1-2s) — includes `detectedParties` if regex succeeded
5. **Two paths:**
   - **Regex found real names:** Dialog shows party confirmation card immediately. Quick scan fires in background (fire-and-forget) for metadata (contract type, risk, summary, red flags).
   - **Regex failed / found generic terms:** Dialog shows subtle "Analyzing contract..." banner. Quick scan fires (includes party extraction). When it completes (~3-5s), banner transitions to party confirmation card.
6. User confirms parties (or swaps) → navigate to editor

```
┌──────────────────────────────────────────┐
│  Contract uploaded successfully           │
│                                           │
│  You are:        Wise Payments Ltd        │
│  Counterparty:   BlackRock Fund Advisors  │
│                              [⇄ Swap]     │
│                                           │
│  Identifying your party helps AI review   │
│  frame findings from your perspective.    │
│                                           │
│              [Confirm & Open →]           │
└──────────────────────────────────────────┘
```

If quick scan returns generic names (contract genuinely uses "Client" / "Service Provider" without identifying actual companies), the confirmation card shows editable text fields so the user can type the real names.

#### For blank contracts (no upload)

When creating a blank contract, skip party detection and quick scan. The party picker appears when the user first clicks "Run AI Review" — a small popover asks "Which party are you?" before analysis starts.

#### Impact

- **Party confirmation** appears instantly (regex) or within ~3-5s (Haiku fallback)
- **Editor chrome** immediately shows: "Prime Brokerage Agreement · Wise ↔ BlackRock · Medium Risk"
- **AI Review tab** renders cached summary + red flag headlines **instantly** — no spinner
- Deep analysis fires when user triggers it; findings populate the walkthrough
- Party context feeds all downstream AI calls
- Quick scan metadata cached on contract row for instant rendering on return visits

---

### 2. Progressive Loading Architecture

**Problem:** v1 makes a single Claude API call and renders nothing until it completes (~60-90s). The user stares at cycling messages.

**Solution:** Two-stage loading. Each stage builds on the last. The user has useful content at every moment.

#### Stage 1: Quick Scan (from upload — instant on AI Review tab open)

Already cached on the contract row. When the user opens the AI Review tab:
- Summary header renders immediately: contract type, risk badge, party names
- Executive summary (3-5 bullets) visible
- Top 3 red flag headlines visible as preview cards
- Below: "Run deep analysis" CTA (or "Running deep analysis..." if already triggered)

**Time-to-first-useful-content: 0 seconds** (cached from upload)

#### Stage 2: Deep Review (main Sonnet call — ~25-40s)

The full fintech-focused analysis:
- All findings (risk, one-sided, vague, consistency, missing)
- Obligations highlighted within findings where notable
- Acceptable clauses
- Full walkthrough populates

**Time-to-full-results: ~25-40 seconds**

#### Pre-Signing Checks (separate, manually triggered)

Pre-signing checks are **not** auto-fired with the deep review. They are a separate action the user explicitly triggers (see Section 4). This keeps the deep review focused on legal analysis and lets users run pre-signing checks independently — before, during, or after the deep review.

#### Why One Deep Call, Not Five

We considered parallelizing the deep review into separate calls (findings, missing clauses, obligations, exposure). **The problem: context fragmentation.** Independent calls produce duplicates (same issue in two calls), inconsistencies (different severity ratings), and incoherent cross-references (exposure summary can't reference specific findings it doesn't know about).

The deep review stays as **one coherent Sonnet call** where Claude sees the full picture.

#### Call Architecture

```
UPLOAD
├── Regex party detection (~0ms) — server-side, during import
│   → party names extracted from preamble
│   → fuzzy match against org name
│
└── Haiku quick scan (~3-5s) — fire-and-forget, only if regex fails
    → party names, contract type, risk level
    → executive summary (3-5 bullets)
    → top 3 red flag headlines
    → cached on contract row

DEEP REVIEW (user triggers via AI Review tab)
└── Full fintech review (Sonnet) — single coherent call
    → findings (risk, one-sided, vague, consistency)
    → missing clauses
    → obligations flagged within findings where notable
    → exposure paragraph in executive summary
    → acceptable clauses

PRE-SIGNING (user triggers manually, independent of deep review)
└── Pre-signing checks (Haiku) — separate manual action
    → blank fields, missing exhibits, execution status, consistency
    → genuinely independent, no overlap with deep review
```

Prompt caching benefits repeat analyses of the same feature type across different contracts (~90% input token savings). The deep review system prompt is 100% static (no per-contract content) and well above the 1024-token caching threshold.

---

### 3. Fintech-Focused Prompt

**Problem:** The v1 prompt covers generic MSA risk areas but has no awareness of fintech-specific concerns. A prime brokerage agreement, a payments processor contract, and a crypto custody agreement all get the same generic analysis.

**Solution:** Replace the generic MSA prompt with a fintech-focused prompt that understands the regulatory, commercial, and operational landscape across payments, wealth, digital assets, and sponsor bank/BaaS relationships.

#### Prompt Coverage Areas

**Core (all fintech contracts):**

- **Liability & indemnification** — caps, scope, carve-outs, consequential damages (unchanged from v1, with market benchmarks)
- **IP & work product** — ownership, pre-existing IP, licensing
- **Termination & exit** — convenience, cause, cure periods, auto-renewal, transition
- **Confidentiality** — scope, duration, exclusions, compelled disclosure

**Fintech-specific — Regulatory & Compliance:**

- **AML/KYC obligations** — who bears the compliance burden, ongoing screening, SAR filing, beneficial ownership verification
- **Regulatory reporting** — what filings are required, to whom, on what cadence
- **Regulatory change management** — who bears the cost/risk when regulations change mid-term
- **Data residency & cross-border transfers** — where data can live, sub-processor notification, FATCA/CRS, Travel Rule (FATF)
- **Licensing requirements** — does the contract assume licenses you may not hold, notification of license changes
- **Audit rights** — your rights over counterparty AND counterparty/regulator rights over you (frequency, scope, cost, notice)
- **Business continuity & DR** — testing cadence, RPO/RTO, geographic redundancy
- **Incident response** — breach notification timelines, scope, remediation obligations
- **Record retention** — what records, how long, what format, cost allocation
- **Insurance** — types (E&O, cyber, crime/fidelity), minimums, evidence deadlines

**Fintech-specific — Commercials:**

- **Fee structures** — transaction fees, tiered pricing, minimum commitments, volume rebates
- **Settlement terms** — T+0/T+1/T+2, netting frequency, triggers
- **Revenue share / rebates** — calculation methodology, audit rights, true-up cadence
- **Pricing escalation** — annual caps, benchmark-linked increases
- **Reserve / holdback** — percentages, holdback periods, release conditions, increase triggers
- **FX risk allocation** — who bears cross-border FX risk, settlement currency, rate lock timing
- **Float handling** — who earns interest on settlement float, calculation, payment

**Fintech-specific — SLAs:**

- **Contractual SLA analysis** — uptime commitments, measurement methodology, service credits, exclusions
- **SLA remedy adequacy** — are service credits meaningful or token? Is termination a remedy for persistent breach?

> **Future improvement:** Compare contractual SLAs against scheme-mandated minimums (e.g., Visa/Mastercard rules). Contractual SLAs weaker than scheme requirements = automatic critical finding.

**Fintech vertical — Payments:**

- **Chargeback & dispute handling** — who handles, response timelines, liability allocation, representment
- **Scheme compliance** — Visa/Mastercard/network rules, responsibility allocation, liability for rule changes
- **PCI-DSS** — certification maintenance, evidence deadlines, audit cost, breach liability
- **Fraud monitoring** — responsibility allocation, liability split, false positive handling
- **Refund processing** — timelines (Reg E is 10 business days provisional), funding, reconciliation
- **Transaction limits & velocity** — contractual caps, breach procedures, increase process
- **Error resolution** — Reg E / PSR obligations, provisional credit timelines, investigation obligations
- **Interchange & fee reconciliation** — calculation methodology, audit rights, true-up

**Fintech vertical — Sponsor Bank / BaaS:**

- **Program management obligations** — oversight duties, reporting to sponsor bank
- **Regulatory oversight rights** — what the sponsor bank retains, escalation paths
- **Suspicious activity escalation** — SAR filing responsibilities, communication protocols
- **Licensing dependency** — if the sponsor bank's license is the basis for your operations, what happens if they lose it
- **Customer complaint handling** — who handles, escalation, regulatory reporting

**Fintech vertical — Wealth Management / Prime Brokerage:**

- **Margin maintenance** — initial/variation margin, intraday calls, posting timing
- **Collateral obligations** — eligible types, haircuts, substitution rights, rehypothecation
- **Client money segregation** — CASS (UK), SEC 15c3-3 (US), commingling restrictions
- **Portfolio reporting** — NAV calculations, position reports, frequency
- **Best execution** — order routing, venue selection, documentation
- **Trade settlement** — T+1/T+2 obligations, failed trade consequences, buy-in procedures
- **Corporate actions processing** — who handles, notification timing, election deadlines
- **Tax reporting** — 1099s, K-1s, FATCA/CRS, withholding obligations
- **Regulatory capital** — maintaining minimum ratios, breach notification

**Fintech vertical — Digital Assets / Crypto:**

- **Custody & segregation** — on-chain vs omnibus, proof of segregation, wallet architecture
- **Key management** — private key control, multi-sig requirements, key rotation
- **On-chain compliance** — OFAC/sanctions screening of wallet addresses, Travel Rule
- **Proof of reserves** — attestation frequency, methodology, ad-hoc triggers
- **Fork/airdrop handling** — which fork to support, airdrop allocation, timing
- **Staking obligations** — unstaking notice periods, slashing risk allocation, reward distribution
- **Smart contract audit** — who audits, frequency, cost allocation
- **State licensing** — money transmitter, BitLicense, notification of changes
- **Cold/hot wallet ratios** — minimum cold storage percentages, rebalancing
- **Key compromise incident response** — distinct from data breach, irreversible loss risk

#### Obligations as Highlights (Not Separate Extraction)

The prompt instructs Claude to **flag notable obligations within findings** — not as a separate extraction table. When a clause creates an obligation that is unusual, onerous, or has a tight deadline, the finding's rationale calls it out:

> "This clause creates a recurring quarterly compliance reporting obligation with a 5-business-day deadline. Missing the deadline is defined as a material breach with no cure period."

Obligations that are standard and reasonable show up as acceptable clauses with a note: "Standard 30-day notice obligation — market terms."

Full obligation extraction (the F6 schema with type, party, deadline, consequence, recurring flag) is a **future feature** — when we build the obligation tracker view and export capabilities.

#### Exposure in Executive Summary

The executive summary includes a **liability exposure paragraph** that aggregates:

- Direct liability cap
- Uncapped carve-outs (IP infringement, confidentiality breach, willful misconduct, etc.)
- Indemnity obligations (especially if separately capped or uncapped)
- Insurance requirements vs. coverage gaps
- A plain-English "worst case" sentence

This is not a separate schema section — it's part of the executive summary text. A dedicated structured exposure breakdown (with fields like `liabilityCap`, `uncappedCarveOuts[]`, `indemnityObligations[]`) is a future feature alongside the obligation tracker.

---

### 4. Pre-Signing Checks (Separate, Manual Trigger)

**Problem:** Pre-signing checks are bundled in the review call but are fundamentally different. Review is about legal analysis and negotiation strategy. Pre-signing is factual document inspection: are there blank fields? Missing exhibits? Has this been executed already?

**Solution:** Separate API call that the user triggers manually, independent of the deep review. Uses Haiku (pattern-matching tasks, not deep reasoning). Results slot into the walkthrough at their document positions.

#### What It Checks

- **Blank fields** — "$X", "TBD", "[amount]", "____" placeholders
- **Missing exhibits** — referenced schedules/exhibits not attached
- **Execution status** — signatures present, fully executed indicators
- **Internal consistency** — definition mismatches, cross-reference errors, section numbering gaps

#### Trigger

A "Run pre-signing checks" button in the AI Review panel (below the walkthrough header, or as a secondary action). The user clicks it when they want to verify the document is ready for execution — this may be before, during, or after the deep review.

#### UI Treatment

Pre-signing alerts render as **Tier 3 rows** in the walkthrough, merged in document order with findings and acceptable clauses:

```
🔴  Schedule B                               ALERT · Missing exhibit
    Referenced in §12 but not attached.
```

- Placed in document order (where the reference appears)
- Distinct visual treatment (warning banner row, not a finding card)
- Not dismissable — factual observations
- Arrive when the user triggers pre-signing (~3-5s with Haiku)

---

### 5. Document-Order Walkthrough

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
- Two-level expansion (see Section 7)
- Click card body → navigate to clause in document

**Tier 3 — Pre-signing alerts (inline)**

```
🔴  Schedule B                               ALERT · Missing exhibit
    Referenced in §12 but not attached.
```

- Placed in document order (where the reference appears), not at the bottom
- Distinct visual treatment (not a finding card — more like a warning banner row)
- Not dismissable — these are factual observations about the document
- **Arrive when user triggers pre-signing checks** (~3-5s with Haiku)

#### Filter Toggle

A toggle at the top of the clause list: **"Show OK clauses"** (on by default).

- **On:** Full walkthrough — all clauses visible, acceptable as compact rows.
- **Off:** Only findings and alerts show (similar to v1, but in document order).

The toggle lets the user build context on first review (toggle on), then focus on remaining issues (toggle off).

#### Empty States

- **All acceptable, no findings:** Centered success state with green checkmark. "All clauses reviewed and found acceptable. No issues detected."
- **All findings handled (applied/accepted/dismissed):** "All issues resolved ✓" with option to re-analyze.

---

### 6. Progress Tracking

#### Sticky Summary Header

The summary bar becomes sticky (pinned to top of panel scroll area) and adds an **issues remaining** counter:

```
┌────────────────────────────────────────────┐
│  Prime Brokerage Agreement    Medium risk   │
│  Wise ↔ BlackRock                           │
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

### 7. Accept Risk Action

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
// Current (v1)
{ "¶13": "dismissed", "¶15": "applied" }

// New (v2) — composite keys prevent anchor collision between features
{
  "review:¶13": { "action": "dismissed" },
  "review:¶15": { "action": "applied" },
  "review:¶7":  { "action": "accepted_risk", "note": "Already negotiated in side letter" },
  "pre_signing:¶22": { "action": "accepted_risk" }  // no note
}
```

Composite key format: `{source}:{anchorId}` — ensures a review finding and a pre-signing alert on the same paragraph don't collide.

Backward compatible — batch SQL migration transforms v1 keys (`"¶7"` → `"review:¶7"`) and string values to `{ action: string }` objects.

---

### 8. Two-Level Finding Disclosure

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

### 9. Visual Hierarchy Improvements

Beyond the three-tier walkthrough, specific visual changes:

#### Summary Header

- **Sticky position** (pinned to top of scroll area)
- **Distinct background:** `bg-white` with subtle bottom shadow, clearly separated from the clause list
- **Contract type + risk badge + issues remaining** on one line
- **Party names** visible: "Wise ↔ BlackRock"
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
4. Server-side: regex extracts party names from first ~1000 chars
5. Import response returns (~1-2s)
6. TWO PATHS:
   a. Regex found real names → party confirmation card appears immediately
      - Quick scan fires in background (fire-and-forget) for metadata
   b. Regex failed / found generic terms → "Analyzing contract..." banner
      - Quick scan fires (includes party extraction)
      - ~3-5s later: banner transitions to party confirmation card
7. Party confirmation card:
   - "You are: Wise Payments Ltd"
   - "Counterparty: BlackRock Fund Advisors"
   - [⇄ Swap] button + editable fields for generic names
   - [Confirm & Open →]
8. Navigate to editor with contract loaded
9. Editor chrome shows: "Prime Brokerage Agreement · Wise ↔ BlackRock · Medium Risk"
10. User clicks AI button → panel opens on AI Review tab
11. INSTANT: Summary header + executive summary + top 3 red flags from quick scan cache
12. User clicks "Run deep analysis" (or auto-trigger)
13. ~25-40s: Full findings + acceptable clauses populate walkthrough
14. Progress counter appears: "7 issues remaining"
15. User works through findings (apply / accept risk / dismiss)
16. Counter hits 0 → "All issues resolved ✓"
17. Optionally: user clicks "Run pre-signing checks" → alerts slot in (~3-5s)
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
4. Confirm → quick scan runs first (fast, ~3-5s)
5. Summary renders → deep review fires
6. Normal progressive loading flow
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
| Time-to-first-useful-content (upload → summary visible) | <5s (quick scan) |
| Time-to-first-finding (AI tab open → first finding card) | <30s (down from ~90s) |
| Accept risk rate (% of findings accepted vs dismissed) | Track — no target yet (new action) |
| Notes added per accept risk | Track — understand if optional notes get used |
| Filter toggle usage (% of sessions that toggle OK clauses off) | Track — validates the toggle decision |
| Time to first interaction (analysis complete → first action) | <30s (walkthrough should orient the user fast) |
| Completion rate (all findings resolved in one session) | >40% |
| Margin indicator click rate | Track — validates in-document nav value |
| Fintech-specific finding rate (% of findings using fintech categories) | Track — validates prompt coverage |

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
- Full obligation extraction + export (future — F6 schema exists, needs UI)
- Structured exposure breakdown (future — alongside obligation tracker)
- Scheme-mandated SLA comparison (future — compare contractual SLAs vs Visa/MC/network minimums)
- Jurisdiction-specific regulatory checklists (future — currently jurisdiction-agnostic with "verify with local counsel" flags)

---

## Version Roadmap (Updated)

| Version | Features |
|---|---|
| **v1.0** ✅ | Core analysis, AI Review tab, finding cards, Apply flow, paragraph anchors, bidirectional nav |
| **v2.0** (this PRD) | Quick scan on upload, progressive loading, fintech prompt, separate pre-signing, guided walkthrough, party detection, accept risk, progress tracking, margin indicators, visual hierarchy |
| **v2.1** | Keyboard shortcuts, inline diff view, batch operations, scheme-mandated SLA comparison |
| **v3.0** | Full obligation extraction + export, structured exposure breakdown, clause focus mode, suggestion outcome tracking, memory engine integration |
