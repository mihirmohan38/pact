# PRD — AI Review v2: Fintech-Focused Guided Contract Review

**Feature:** Contextual clause-level AI review with fintech domain expertise, left-margin finding bubbles, finding chat, progressive loading, and party awareness
**Status:** Phase 1 complete, Phases 2-5 designed
**Depends on:** AI Contract Review v1.0 (complete), Phase 5 Sharing (complete)
**Supersedes:** v1.0 UX (severity-grouped findings list in right panel → contextual left-margin bubbles + enriched clause indicators)

---

## Problem

### The v1 Experience (What's Wrong)

AI Contract Review v1 delivers accurate analysis, but the **UX doesn't match how people actually review contracts**. When a user at Wise uploads a BlackRock MSA and clicks "Run AI Review," they get:

1. **AI steals the comments panel.** The AI Review tab replaces the Annotations tab in the right panel. Opening AI review hides all inline annotation bubbles (comments + redlines). The user loses visibility into their collaborative context the moment they engage with AI findings. After applying a suggestion (which creates a redline), they can't see the new redline without switching tabs.

2. **A severity-grouped dump.** Findings are bucketed into Critical → Notable → Informational. This means the user is jumping between severity buckets, not reading the contract. They have no sense of the document's structure or flow.

3. **Zero context building.** The clauses the AI found acceptable — the ones that build the user's mental model of "what's fine" — are hidden in a collapsed section at the very bottom. The user can't efficiently skim through the contract because the green-light clauses are invisible.

4. **No progress tracking.** There's no indicator of "I've reviewed 5 of 12 findings." Dismissed findings disappear, applied ones get muted, but the summary bar still says "3 critical" even after you've handled all 3. The user has no sense of completion.

5. **Visual uniformity.** Everything in the panel — summary, findings, acceptable clauses — uses the same card treatment (`CardShell` with `px-6 py-5`). At a glance, it's a wall of sameness. Hard to differentiate what's important from what's not.

6. **No party context.** The AI doesn't know which party the user is. "One-sided in BlackRock's favor" means something completely different depending on whether you're Wise or BlackRock. Findings say "favors the counterparty" but don't identify who that is.

7. **Wrong semantic actions.** The only actions are "Apply fix" and "Dismiss." Contract review has a critical third state: "I see the risk, I'm intentionally accepting it." Dismiss implies the finding is irrelevant. There's no way to say "I've read this, I understand, I'm proceeding."

8. **No way to refine suggestions.** The AI proposes replacement language, but if the user wants a variation ("keep the limitation but add a cure period"), the only option is to dismiss the suggestion and manually edit. There's no conversational refinement.

9. **90+ seconds of dead wait.** The user clicks "Run AI Review" and stares at cycling loading messages for 60-90 seconds. Nothing useful appears until the entire analysis completes. The UI gives zero value during the wait.

10. **Generic MSA prompt.** The system prompt covers basic MSA risk areas but has no awareness of fintech-specific concerns: regulatory obligations, settlement terms, sponsor bank relationships, custody requirements, compliance mandates. A fintech in-house counsel reviewing a prime brokerage agreement gets the same analysis as someone reviewing an IT services contract.

11. **Pre-signing checks bundled with review.** Pre-signing checks (blank fields, missing exhibits, execution status) are fundamentally different from negotiation-focused contract review. They're factual document inspection, not legal analysis. Bundling them in the same call means they can't be separated in timing or UI treatment.

### The Gap

The fundamental problem: v1 puts AI findings **in a panel that competes with human collaboration**. The AI review tab and the comments tab can't coexist. And the interaction model is a static findings list when what users need is **contextual, in-place review with the ability to converse and refine**.

---

## Vision

**Contextual, clause-level AI review built for fintech.** Every analyzed clause gets an indicator in the left margin. Clicking an indicator opens a finding bubble — right there, next to the clause — where the user can read the analysis, apply the fix, accept the risk, or **chat with the AI to refine the suggestion**. The right side stays untouched for human collaboration (comments, redlines, annotation panel).

The user should feel like they have an AI reviewer sitting in the left margin of their document, while their human collaborators live in the right margin. Two channels, no competition.

**Critically:** the user gets useful content within seconds of upload, not minutes.

### Key Shifts from v1

| v1 (Current) | v2 (Proposed) |
|---|---|
| AI findings in right panel (replaces comments) | AI findings in left-margin bubbles (comments untouched) |
| Grouped by severity | Clause indicators in document order, findings accessible per-clause |
| Panel hides inline annotation bubbles | Annotation bubbles always visible on the right |
| Only Apply and Dismiss | Apply + Accept Risk + Dismiss + always-available chat input for Q&A and refinement |
| No conversational refinement | Chat with AI per-finding to iterate on suggestions |
| Acceptable clauses hidden at bottom | Inline as green dots in left margin |
| Pre-signing alerts bundled in review | Separate manual call, inline at document position |
| Generic MSA prompt | Fintech-focused (wealth, crypto, payments, BaaS) |
| Nothing until full analysis completes | Quick scan on upload → instant summary, deep review loads progressively |
| No progress indicator | `X issues remaining` counter |
| No party context | Party detected at upload, framed in findings |
| No ad-hoc AI assistance | "Ask AI" on any text selection via FloatingContextBar |
| Uniform card treatment in panel | Three visual tiers in indicators (acceptable / finding / resolved) |
| Single expand level | Two-level disclosure in finding bubbles (detail → more context) |
| No in-document indicators | Continuous clause indicator line in left margin |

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
- Deep analysis fires when user triggers it; findings populate clause indicators and left bubbles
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
- Left-margin clause indicators populate; finding bubbles become available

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

**Solution:** Separate API call that the user triggers manually, independent of the deep review. Uses Haiku (pattern-matching tasks, not deep reasoning). Results slot into the AI Review tab at their document positions.

#### What It Checks

- **Blank fields** — "$X", "TBD", "[amount]", "____" placeholders
- **Missing exhibits** — referenced schedules/exhibits not attached
- **Execution status** — signatures present, fully executed indicators
- **Internal consistency** — definition mismatches, cross-reference errors, section numbering gaps

#### Trigger

A "Run pre-signing checks" button in the AI Review tab (below the walkthrough header, or as a secondary action). The user clicks it when they want to verify the document is ready for execution — this may be before, during, or after the deep review.

#### UI Treatment

Pre-signing alerts render as **alert rows** in the AI Review tab, merged in document order with findings and acceptable clauses:

```
🔴  Schedule B                               ALERT · Missing exhibit
    Referenced in §12 but not attached.
```

- Placed in document order (where the reference appears)
- Distinct visual treatment (warning banner row, not a finding card)
- Not dismissable — factual observations
- Arrive when the user triggers pre-signing (~3-5s with Haiku)

---

### 5. Left-Margin Clause Indicators + Finding Bubbles

**The core UX change.** Replace the right-panel-centric AI review interaction with contextual left-margin bubbles anchored to each clause.

#### Design Rationale

The v1 AI Review tab lives in the right-side annotations panel — the same panel used for comments and redlines. Opening AI review hides inline annotation bubbles and replaces the comments tab. This forces the user to choose between AI analysis and human collaboration.

The v2 model separates these into two spatial channels:

- **Left margin** — AI analysis (clause indicators + finding bubbles)
- **Right margin** — Human collaboration (comment/redline bubbles + annotations panel)

This mirrors a natural reading flow: AI context on the left, source text in the center, human discussion on the right.

#### Clause Indicator Line

After AI review completes, a continuous vertical indicator line appears in the left margin of the document, aligned to analyzed clauses:

| State | Indicator | Color |
|---|---|---|
| Acceptable | Thin line segment | Green (muted sage) |
| Finding (unresolved) | **Thick** line segment | Red (critical) / Amber (notable) / Gray (informational) |
| Finding (resolved — applied or accepted) | Thin line segment with check | Green |
| Not analyzed | No indicator | — |

**Behavior:**
- **Always visible** once AI review has run (persists across panel open/close, tab switches)
- **Cleared** on re-analysis (fresh indicators computed from new results)
- **Clickable** — thick segments (findings) open the finding bubble on the left side
- Acceptable (thin green) segments are informational only — no click action

#### Finding Bubbles (Left Side)

When the user clicks a finding indicator, a **finding bubble** opens on the left side of the document, anchored to that clause's vertical position. This is the primary interaction surface for AI findings.

**Finding bubble contents:**

```
┌─────────────────────────────────────────┐
│  ⚠ CRITICAL · One-sided                 │
│  Limitation of Liability (§7)           │
│                                         │
│  Liability cap applies only to          │
│  BlackRock — no mutual cap. Wise has    │
│  unlimited exposure for uncapped        │
│  categories.                            │
│                                         │
│  ▸ Current language                     │
│  ▸ Suggested language                   │
│  ▸ More context (market standard,       │
│    negotiability)                        │
│                                         │
│  [✦ Apply]  [✓ Accept risk] [✕ Dismiss] │
│                                         │
│  ┌─────────────────────────────────┐    │
│  │ Ask anything...            [→]  │    │
│  └─────────────────────────────────┘    │
└─────────────────────────────────────────┘
```

The chat input is **always visible** at the bottom of the finding bubble — no separate "Chat" button to click. The user can start typing immediately, whether to ask a question or request a refinement. When the user sends a message, the chat thread area appears between the action buttons and the input field, and the bubble grows dynamically (up to 75% viewport height, then scrolls).

**Sizing:**
- Width: ~320-360px (slightly wider than right-side comment bubbles at 280px, because finding content is denser)
- Height: **Dynamic** — grows with content up to **75% of viewport height**, then scrolls internally
- The finding summary, disclosure sections, and action buttons are always visible; chat thread (when active) scrolls within the remaining space

**Visual treatment:**
- Frosted glass background consistent with right-side comment bubbles
- Severity-tinted top accent (red/amber/gray, matching the indicator)
- Subtle AI indicator (small sparkle icon in header) to distinguish from human comment bubbles
- Shadow + border consistent with design system

**Interaction:**
- **One bubble open at a time.** Clicking a different indicator closes the current bubble and opens the new one. No multi-bubble stacking on the left.
- **Click outside to dismiss.** Clicking the document or another UI element closes the bubble (unless a chat is in progress — see Section 6).
- **Scroll to clause.** Opening a bubble smooth-scrolls the editor so the relevant clause is visible alongside the bubble.
- **Two-level disclosure within bubble** (see Section 8).

#### Finding Bubble vs. Right-Side Comment Bubbles

| Property | Finding bubble (left) | Comment bubble (right) |
|---|---|---|
| Position | Left margin, anchored to clause indicator | Right margin, anchored to text mark |
| Trigger | Click clause indicator | Click comment mark or bubble |
| Width | 320-360px | 280px |
| Content | AI analysis + actions + chat | Human thread + replies |
| Concurrency | One at a time | Multiple visible simultaneously |
| Persistence | Transient (closes on click-away) | Persistent (always visible when panel closed) |

#### Relationship to AI Review Tab (Right Panel)

The AI Review tab in the right-side annotations panel **remains as a dashboard/triage view**. It shows:

- Summary header (contract type, risk, party names, issues remaining counter)
- Executive summary from quick scan
- Full list of findings (document-order) with severity badges and status
- Acceptable clause rows
- Pre-signing alerts (when triggered)

The AI Review tab is a **read-only overview** — the user scans it to see all findings at once, get the executive summary, and track progress. The actual work (applying, chatting, dismissing) happens through the left-margin finding bubbles.

Clicking a finding row in the AI Review tab → scrolls the editor to that clause and opens the finding bubble on the left.

---

### 6. Chat with Findings

**Problem:** The AI proposes replacement language, but if the user wants a variation ("keep the limitation but add a cure period"), the only option is to dismiss the suggestion and manually edit. There's no way to iterate. And not every interaction with a finding is about editing — sometimes the user just wants to understand the risk before deciding.

**Solution:** A chat thread within each finding bubble that handles both **clarification** (Q&A about the finding) and **guided refinement** (iterating on the suggested language). The AI infers intent from the user's message — no mode toggle needed.

#### Three Chat Modes (Implicit, AI-Inferred)

The user never selects a mode. They just type. The AI determines the response type:

| User intent | Example message | AI response type |
|---|---|---|
| **Clarification** | "Why is this risky?" "What does market look like?" | Conversational explanation — no suggestion update |
| **Guided refinement** | "Add a cure period" "Make it mutual" "Cap at 2x fees" | Explanation of what changed + **updates the Suggested Language block at the top of the bubble** |
| **Exploration → eventual edit** | Starts with clarification, then "ok rewrite it with what we discussed" | Mix — conversational turns first, then a refinement turn that updates the suggestion |

#### The Canonical Suggestion Model

There is always **one** suggested language block in the finding bubble — the collapsible "Suggested language" section that exists from the initial analysis. Chat refinements **update this block in place** rather than creating new suggestion blocks in the chat thread.

This means:
- **Single Apply target.** The [✦ Apply] button always applies the current suggestion at the top. No ambiguity.
- **Chat stays conversational.** The thread contains the AI's explanation of *what it changed and why*, not repeated full clause text. Keeps the bubble compact.
- **Clear cause-and-effect.** User asks for a change → suggestion box updates → a "Revised" tag appears on the suggestion block.

#### Finding Bubble Layout (With Chat Active)

```
┌─────────────────────────────────────────┐
│  ⚠ CRITICAL · One-sided                 │
│  Limitation of Liability (§7)           │
│                                         │
│  Liability cap applies only to          │
│  BlackRock — no mutual cap.             │
│                                         │
│  ▾ Current language                     │
│  "Provider's liability shall not..."    │
│                                         │
│  ▾ Suggested language        Revised ↻  │
│  "Each party's liability shall not      │
│  exceed [cap], provided that the non-   │
│  breaching party has given 30 days'     │
│  written notice..."                     │
│                                         │
│  [✦ Apply]  [✓ Accept risk] [✕ Dismiss] │
│                                         │
│  ─── Chat ──────────────────────────    │
│                                         │
│  You: Why is this risky?                │
│                                         │
│  AI: The liability cap only applies to  │
│  BlackRock, meaning Wise has unlimited  │
│  exposure for uncapped categories       │
│  including IP infringement and...       │
│                                         │
│  You: Add a 30-day cure period          │
│                                         │
│  AI: Updated the suggestion above —     │
│  added a 30-day written notice          │
│  requirement before liability triggers. │
│  The key addition is in the second      │
│  sentence.                              │
│                                         │
│  You: Also make the cap 3x annual fees  │
│                                         │
│  AI: Updated — cap is now 3x aggregate  │
│  annual fees paid, and the cure period  │
│  is preserved.                          │
│                                         │
│  ┌─────────────────────────────────┐    │
│  │ Ask anything...            [→]  │    │
│  └─────────────────────────────────┘    │
└─────────────────────────────────────────┘
```

**Key things to notice:**
- The "Suggested language" block at the top shows the **latest** refined version, with a "Revised ↻" tag
- Clarification responses ("Why is this risky?") don't touch the suggestion box — no "Revised" tag appears
- Refinement responses ("Add a cure period") update the suggestion box and the AI explains *what changed* in the thread
- The [✦ Apply] button always applies whatever is currently in the suggestion box
- Action buttons remain visible between the suggestion and the chat, not buried at the bottom

#### Revision History

The **"Revised ↻"** tag on the suggestion block is interactive:

- **Click** → dropdown showing revision history as a list of short descriptions:
  - "Original suggestion"
  - "+30-day cure period"
  - "+3x annual fee cap"
- **Click any entry** → previews that version in the suggestion box (with a "Restore this version" button)
- This lets the user revert to an earlier refinement or the original if they went down a wrong path

The revision history is **ephemeral** (session-only, same as the chat thread). It's stored in component state alongside the chat messages.

#### Chat API — Structured Response

The chat API endpoint returns a structured response:

```typescript
interface ChatResponse {
  /** Conversational explanation — always present */
  message: string;
  /** Revised clause language — only present when the AI is proposing an edit */
  suggestion?: string;
}
```

The frontend uses this to determine behavior:
- `suggestion` present → update the Suggested Language block, show "Revised ↻" tag, render `message` in the chat thread as explanation
- `suggestion` absent → render `message` in the chat thread only, don't touch the suggestion block

The AI naturally infers when to include `suggestion` based on the user's message. "Why is this risky?" → no suggestion. "Add a cure period" → suggestion included. No mode toggle, no buttons — the LLM handles intent detection.

#### Chat Flow

1. User opens a finding bubble (click left-margin indicator)
2. A text input is visible at the bottom of the bubble: "Ask anything..."
3. User types a message — could be a question, a refinement instruction, or anything
4. AI responds:
   - **If clarification:** conversational response appears in chat thread. Suggestion box unchanged.
   - **If refinement:** suggestion box at top updates in place with "Revised ↻" tag. Chat thread shows explanation of what changed.
5. User can continue — mix of clarification and refinement turns freely
6. When ready: click [✦ Apply] to insert the current suggestion, or [✓ Accept risk], or [✕ Dismiss]

#### Chat Behavior

- **Ephemeral.** Chat threads are session-only. Closing the bubble or refreshing the page clears the chat and revision history. No DB persistence for chat messages.
- **Context-aware.** The chat API call includes: the original finding, the current suggested language (including any prior refinements), the clause text, the contract context, and the full conversation history. The AI has complete context for every turn.
- **Single canonical suggestion.** The suggestion box at the top of the bubble is the single source of truth. Chat never creates competing suggestion blocks in the thread.
- **Revision history.** Each refinement is tracked in session state. The "Revised ↻" tag provides access to the full history with restore capability.
- **Re-analysis resets.** If the user re-runs AI review, all finding bubbles, chat threads, and revision histories are wiped (consistent with existing `findingActions` clean-slate behavior).
- **Bubble stays open during chat.** Click-outside-to-dismiss is suppressed while a chat is active (has at least one message). The user must explicitly close (X button) or navigate away.

#### What Chat Does NOT Do

- Chat does not create comments or redlines by itself — only through the explicit [✦ Apply] action on the canonical suggestion
- Chat does not persist across sessions — it's a working scratchpad, not an audit trail
- Chat does not support multi-finding conversations ("compare §7 and §12") — each chat is scoped to one finding
- Chat responses never include full clause text inline in the thread — revised language goes to the suggestion box, the thread gets the explanation

---

### 7. Ad-Hoc AI on Text Selection

**Problem:** The finding-linked chat is about refining suggestions the AI already made. But users also need ad-hoc AI assistance on arbitrary text — "is this enforceable?", "rewrite in plain English", "what's market for this term?".

**Solution:** An **Ask AI** button in the FloatingContextBar (the action pill that appears on text selection). This is a separate entry point from finding-linked chat.

#### Trigger

1. User selects text in the document
2. FloatingContextBar appears (existing: Comment, Suggest buttons)
3. New: **✦ Ask AI** button added to the bar
4. Click → opens a small chat bubble anchored to the selection

#### Interaction

- The chat bubble appears near the selection (positioned contextually — right margin if space allows, or below the context bar)
- Pre-populated with the selected text as context
- User types a question or instruction
- AI responds in the bubble
- If the response includes suggested replacement language: **[✦ Apply]** button to insert as tracked change
- Bubble dismisses on click-outside or explicit close

#### Differences from Finding Chat

| Property | Finding chat | Ad-hoc AI |
|---|---|---|
| Trigger | Click Chat on a finding bubble | Select text → Ask AI in context bar |
| Context | Full finding + clause + contract | Selected text + surrounding context |
| Anchored to | Left-margin finding indicator | Text selection (right side or inline) |
| Pre-existing analysis | Yes (finding already exists) | No (fresh query) |

---

### 8. Accept Risk Action

A new finding action alongside Apply and Dismiss. (Chat is not a discrete action — it's an always-available input at the bottom of every finding bubble.)

| Action | Meaning | Visual | Persistence |
|---|---|---|---|
| **Apply** | Insert the current suggested language as a tracked change (may be original or chat-refined) | Indicator turns green check, bubble shows "✓ Applied" | `findingActions` JSONB |
| **Accept risk** | "I've read this, I understand the risk, I'm proceeding" | Indicator turns green check, bubble shows "✓ Accepted" + optional note | `findingActions` JSONB |
| **Dismiss** | "This isn't relevant / AI got it wrong" | Indicator turns green check, bubble closes | `findingActions` JSONB |

#### Accept Risk Flow

1. User clicks **[✓ Accept risk]** on a finding bubble.
2. Bubble immediately transitions to "accepted" state (muted, shows "✓ Accepted").
3. An optional inline text input appears: "Add a note (optional)..."
4. If the user types a note and presses Enter, it's saved.
5. The left-margin indicator transitions to resolved state (green check).
6. The finding is now resolved — notes are visible if the user re-opens the bubble.

#### Resolved Findings

Resolved findings (applied, accepted, or dismissed) persist in the DB via `findingActions` JSONB. The user can:

- See resolved state on the left-margin indicator (green check)
- Click the resolved indicator to re-open the finding bubble in read-only mode (shows what was done: "Applied", "Accepted — note: Already negotiated in side letter", or "Dismissed")
- The AI Review tab in the right panel also reflects resolved state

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

### 9. Two-Level Finding Disclosure

Finding bubbles have two expansion levels instead of one.

#### Level 1 — Quick View (default on open)

Shows what most users need to make a decision:
- **Finding summary** (severity badge + category + one-line description)
- **Rationale** (why it matters — 2-3 sentences)
- **Current language** (red-tinted collapsible quote block)
- **Suggested language** (green-tinted collapsible quote block)
- **Action buttons** (Apply / Chat / Accept risk / Dismiss)

#### Level 2 — Full Context (click "More context" link)

Additional detail for users who want the full picture:
- **Market standard** (what's normal for this contract type)
- **Negotiability badge** (high / medium / low / none)
- **Fallback language** (compromise position — amber-tinted quote block)

#### Why Two Levels

The v1 expanded card shows ALL fields at once (rationale + market standard + negotiability + current + suggested + fallback + actions). That's 6-7 sections in one card. Most users only need the rationale + suggested fix to decide. Market standard and negotiability are "nice to have" context — valuable for complex negotiations, noise for quick reviews.

The two-level disclosure keeps the bubble compact by default while making deep context available on demand.

---

### 10. Progress Tracking

#### Issues Remaining Counter

The AI Review tab summary bar includes an **issues remaining** counter:

```
┌────────────────────────────────────────────┐
│  Prime Brokerage Agreement    Medium risk   │
│  Wise ↔ BlackRock                           │
│  3 issues remaining                         │
│  ▾ Executive summary...                     │
├────────────────────────────────────────────┤
│  [findings list scrolls below]             │
```

- **"X issues remaining"** counts findings that are NOT applied, accepted, or dismissed.
- Updates live as the user works through findings (via left bubbles or panel).
- When it hits 0: "All issues resolved ✓" replaces the count (green text).

#### Left-Margin Visual Progress

The clause indicator line itself serves as a progress visualization:

- **Before review:** No indicators
- **During review:** Indicators appear as findings are computed
- **Working through:** Mix of colored (unresolved) and green (resolved) segments
- **Complete:** Entire left margin is green — visual signal that the full contract has been reviewed

---

### 11. Visual Hierarchy Improvements

#### Summary Header (AI Review Tab)

- **Sticky position** (pinned to top of scroll area)
- **Distinct background:** `bg-white` with subtle bottom shadow, clearly separated from the clause list
- **Contract type + risk badge + issues remaining** on one line
- **Party names** visible: "Wise ↔ BlackRock"
- **Executive summary** collapsible (default: expanded on first visit, collapsed on return)

#### AI Review Tab Finding Rows

- **Severity-tinted row background:**
  - Critical: `bg-[oklch(0.98_0.015_25)]` (barely-there red wash)
  - Notable: `bg-[oklch(0.98_0.01_70)]` (barely-there amber wash)
  - Informational: transparent
- **4px left accent bar** with severity color
- **Clause name** in the row instead of `(¶13)` — anchor IDs are internal plumbing
- **Click row → opens left-margin finding bubble + scrolls editor**

#### Acceptable Rows (AI Review Tab)

- **No card treatment** — just a list row on the panel background
- **Muted green** for the check icon (not vibrant — these are "all clear" signals, not celebrations)
- **One text size** (`text-[13px]`) — both clause name and summary on one line

#### Finding Bubbles (Left Margin)

- Frosted glass: `bg-[oklch(0.98_0.003_85_/_0.92)] backdrop-blur-xl` (consistent with right-side bubbles)
- Severity accent: 4px top border in severity color
- AI sparkle icon in header (distinguishes from human comment bubbles visually)
- Action buttons: primary green for Apply, secondary for Chat/Accept Risk, ghost for Dismiss

---

## Spatial Layout Summary

After AI review is run, the editor layout has three clear channels:

```
┌────────────────────────────────────────────────────────────────────────┐
│  [Header: title, status, actions, Share, avatar]                      │
│  [Menu bar: File, Edit, View, Insert, Format]                         │
│  [Toolbar: formatting controls]                                       │
├────────────┬──────────────────────────────┬────────────┬──────────────┤
│            │                              │            │              │
│  Left      │      Document Canvas         │   Right    │  Annotations │
│  margin    │      (A4 pages, 794px)       │   margin   │  Panel       │
│            │                              │            │  (510px,     │
│  Clause    │                              │  Comment   │   optional)  │
│  indicator │                              │  & redline │              │
│  line      │                              │  bubbles   │  Tabs:       │
│  (8-16px)  │                              │  (280px)   │  Annotations │
│            │                              │            │  AI Review   │
│  Finding   │                              │            │              │
│  bubble    │                              │            │              │
│  (320-     │                              │            │              │
│  360px,    │                              │            │              │
│  opens on  │                              │            │              │
│  click)    │                              │            │              │
│            │                              │            │              │
├────────────┴──────────────────────────────┴────────────┴──────────────┤
│  Left = AI analysis    Center = Source text    Right = Human collab   │
└────────────────────────────────────────────────────────────────────────┘
```

**Key spatial rules:**

1. Finding bubbles (left) and comment bubbles (right) never overlap — they're on opposite sides.
2. Only one finding bubble is open at a time (left side stays clean).
3. Comment bubbles are always visible when the annotations panel is closed — AI review no longer hides them.
4. The annotations panel (right, 510px) can be open simultaneously with a finding bubble (left). The document squeezes but nothing breaks. This is an edge case — the typical flow is: use left bubbles for AI work, use right panel for annotation triage.
5. The finding bubble overlaps the left portion of the document canvas. This is acceptable because the bubble is transient and anchored to the clause being reviewed.

---

## Finding Lifecycle (Updated)

| State | Trigger | Left Indicator | Bubble | Counter Impact |
|---|---|---|---|---|
| **Active** | Analysis complete | Colored (severity) thick segment | Full finding + actions | Counts toward "issues remaining" |
| **Applied** | User clicks Apply (or Apply revision from chat) | Green check, thin segment | Read-only "✓ Applied" | Decrements counter |
| **Accepted** | User clicks Accept risk | Green check, thin segment | Read-only "✓ Accepted" + note | Decrements counter |
| **Dismissed** | User clicks Dismiss | Green check, thin segment | Read-only "Dismissed" | Decrements counter |
| **Stale** | Document edited post-analysis | Unchanged (still showing old analysis) | Stale banner, "Re-analyze" in AI Review tab | No change |
| **Expired** | Re-analysis produces new results | All indicators reset | All bubbles + chats cleared | Full reset |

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
      - Quick scan fires in background for metadata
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
```

### Flow 2: AI Review — Clause Indicator Interaction

```
1. User clicks AI button → AI Review tab opens in right panel
2. INSTANT: Summary header + executive summary + red flags from quick scan cache
3. User clicks "Run deep analysis"
4. ~25-40s: Findings computed. Left-margin clause indicators appear.
5. User sees continuous indicator line: green (acceptable), red/amber (findings)
6. User clicks a red thick segment on the left margin
7. Finding bubble opens on the left, anchored to that clause
8. Bubble shows: severity, finding summary, rationale, current/suggested language
9. User can:
   a. [✦ Apply] → tracked change inserted, indicator turns green
   b. Type in the chat input → ask questions or request refinements (see Flow 3)
   c. [✓ Accept risk] → optional note, indicator turns green
   d. [✕ Dismiss] → indicator turns green, bubble closes
10. User clicks next indicator → previous bubble closes, new one opens
11. Progress: "3 issues remaining" → "2 issues remaining" → ... → "All issues resolved ✓"
12. Left margin fully green = contract fully reviewed
```

### Flow 3: Chat with a Finding (Clarification → Refinement)

```
1. User has a finding bubble open (from Flow 2)
2. Types in the chat input: "Why is this risky?"
3. AI responds with explanation in chat thread — suggestion box unchanged
4. User types: "What does market standard look like for this?"
5. AI responds with market context — still no suggestion update
6. User types: "Ok, add a 30-day cure period"
7. AI updates the Suggested Language block at the top of the bubble
   - "Revised ↻" tag appears on the suggestion box
   - Chat thread shows: "Updated the suggestion above — added a 30-day written notice..."
8. User types: "Also cap it at 3x annual fees"
9. Suggestion box updates again, revision history now has 3 entries
   - Chat thread shows: "Updated — cap is now 3x aggregate annual fees, cure period preserved"
10. User clicks [✦ Apply] → tracked change inserted with the current suggestion
11. Indicator turns green. Bubble shows "✓ Applied"
12. Chat thread + revision history are ephemeral — gone on bubble close or page refresh
```

### Flow 4: Ad-Hoc AI on Text Selection

```
1. User selects a paragraph of text in the document
2. FloatingContextBar appears: [Comment] [Suggest] [✦ Ask AI]
3. User clicks [✦ Ask AI]
4. Small chat bubble opens near the selection
5. User types: "Is this non-compete enforceable in California?"
6. AI responds with analysis
7. User can follow up or close the bubble
8. If AI suggests replacement text: [✦ Apply] inserts as tracked change
```

### Flow 5: Return Visit (Cached Results)

```
1. User opens contract (results cached from previous session)
2. Left-margin indicators render immediately from cached analysis
3. Previous finding actions (applied/accepted/dismissed) restored — indicators show correct states
4. AI Review tab shows cached dashboard view
5. If document changed → stale banner + "Re-analyze" button
6. Chat threads from previous session are gone (ephemeral)
```

### Flow 6: Blank Contract (No Upload)

```
1. User creates blank contract → types or pastes content
2. Clicks AI button → AI Review tab opens
3. Party not set → small popover before analysis:
   "Which party are you reviewing as?"
   [text input] + [detected suggestions if possible]
4. Confirm → quick scan runs first (fast, ~3-5s)
5. Summary renders → deep review fires
6. Normal progressive loading flow → indicators appear on completion
```

---

## Metrics

### Updated from v1

| Metric | v1 Target | v2 Target | Why Higher |
|---|---|---|---|
| AI Review activation rate | >40% | >50% | Party context + contextual bubbles make it more useful |
| Average findings interacted with | >3 | >6 | Left-margin indicators make every finding visible and accessible |
| Apply rate (critical/notable) | >30% | >35% | Chat refinement + Accept Risk capture intent that was previously Dismiss |
| Return usage | >60% | >70% | Better UX = more repeat usage |

### New Metrics

| Metric | Target |
|---|---|
| Time-to-first-useful-content (upload → summary visible) | <5s (quick scan) |
| Time-to-first-finding (AI tab open → first finding card) | <30s (down from ~90s) |
| Accept risk rate (% of findings accepted vs dismissed) | Track — no target yet (new action) |
| Notes added per accept risk | Track — understand if optional notes get used |
| Chat initiation rate (% of findings where user opens chat) | Track — validates chat feature value |
| Chat-to-apply rate (% of chats that result in an Apply revision) | Track — validates chat driving real edits |
| Average chat turns per finding | Track — understand conversation depth |
| Ad-hoc AI usage (% of sessions using Ask AI on selection) | Track — validates selection-based AI |
| Time to first interaction (analysis complete → first action) | <30s (contextual bubbles should orient fast) |
| Completion rate (all findings resolved in one session) | >40% |
| Margin indicator click rate | Track — validates left-bubble interaction model |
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
- Chat persistence across sessions (future — currently ephemeral by design)
- Multi-finding chat ("compare §7 and §12") — each chat is scoped to one finding
- Multi-bubble (opening multiple finding bubbles simultaneously on the left)

---

## Version Roadmap (Updated)

| Version | Features |
|---|---|
| **v1.0** ✅ | Core analysis, AI Review tab, finding cards, Apply flow, paragraph anchors, bidirectional nav |
| **v2.0 Phase 1** ✅ | Fintech prompt, discriminated union schemas, UI groundwork (severity tints, clause names, visual hierarchy) |
| **v2.0 Phase 2** | Party detection + quick scan on upload, progressive loading, accept risk action, data model migration |
| **v2.0 Phase 3** | Left-margin clause indicators (enriched from current dots to continuous line), finding bubbles (left side), AI Review tab as dashboard |
| **v2.0 Phase 4** | Chat with findings (ephemeral, per-finding), ad-hoc AI on text selection (FloatingContextBar) |
| **v2.0 Phase 5** | Pre-signing checks (separate Haiku call, manual trigger), progress tracking (counter + visual) |
| **v2.1** | Keyboard shortcuts, inline diff view, batch operations, scheme-mandated SLA comparison |
| **v3.0** | Chat persistence, full obligation extraction + export, structured exposure breakdown, clause focus mode, suggestion outcome tracking, memory engine integration |
