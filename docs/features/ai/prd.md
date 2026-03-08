# PRD — AI-Powered Contract Intelligence

**Feature:** Phases 7 & 8 — AI Analysis Pipeline + AI Review UX
**Status:** Specced, not started
**Depends on:** Phase 3 (Collab, ~80% done), Phase 4 (Redlines), Phase 1 (DocxImporter)

---

## Problem

Contract review is slow, manual, and dangerously dependent on institutional memory that lives in individual lawyers' heads.

Today, when a redlined contract lands on a lawyer's desk, they:

1. Read every single change — even the 70% that are cosmetic or standard
2. Manually assess risk by recalling past deals and org positions — or they don't, because they can't remember
3. Draft counter-proposals from scratch, unaware that their colleague accepted identical language last month
4. Extract obligations by hand into spreadsheets or task trackers
5. Repeat this for every contract, learning nothing structurally from the last deal

The cost is not just time. It's inconsistency (different lawyers, different positions), missed risk (gaps and contradictions buried in 40-page agreements), and lost leverage (conceding on terms you've successfully pushed back on before).

Generic "AI for legal" tools offer summarisation and chat interfaces. These are useful but shallow — they know nothing about YOUR org's positions, YOUR deal history, or YOUR risk tolerance. They treat every contract as if it's the first one you've ever seen.

---

## Vision

Pact's AI does two things:

1. **Day one, no setup:** Compress hours of manual review into seconds of structured insight. Triage changes, flag risk, extract obligations, detect gaps — on any document, immediately.

2. **Over time:** Build an institutional negotiation memory that makes every deal faster. Per-org, per-lawyer, per-clause-type, per-counterparty. The system remembers what you've forgotten.

Day-one value gets them in the door. Memory is why they stay.

---

## Users

### Primary: In-House Counsel at Growth-Stage Companies (Series A–C)

**Profile:** 1–5 person legal team. Handles 20–100+ contracts per quarter across vendor agreements, customer contracts, NDAs, partnership deals. No dedicated contract management tool — they use Google Docs, Word, and email.

**Pain points:**
- Spends 30–60 minutes per contract on first-pass review that is largely mechanical
- No structured way to recall "what did we accept last time with this vendor?"
- Inconsistency across the team — each lawyer has their own mental playbook
- Business stakeholders ask "is this contract safe?" and the answer requires reading the whole thing
- Compliance obligations (especially in fintech: AML, sanctions, data protection) are extracted manually and tracked in spreadsheets

**What they'll pay for:** Anything that compresses review time without reducing thoroughness. They want to spend their time on judgment, not reading.

### Secondary: Business Stakeholders Who Touch Contracts

**Profile:** Sales VPs, founders, ops leads who need to review or approve contracts but aren't lawyers. They sign NDAs, vendor agreements, and partnership deals. They don't understand legalese.

**Pain points:**
- Can't parse contract language without asking legal for a translation
- Don't know what's risky vs. standard — everything looks equally dense
- Want to move fast but feel uncomfortable signing things they don't fully understand

**What they'll use:** Plain English translation, risk summary, obligation extraction. They won't use the full review workflow — they need the output, not the process.

### Tertiary: SMB Legal / Founders Acting as Legal

**Profile:** Companies too small for in-house counsel. The founder, COO, or head of ops reviews contracts. They know their business but not contract law.

**Pain points:**
- No legal training to assess risk
- Can't afford outside counsel for every vendor agreement
- Miss critical clauses because they don't know what to look for

**What they'll use:** Missing clause detection, one-sided language flagging, plain English translation. The features that compensate for expertise they don't have.

---

## Entry Points

Two paths converge on the same moment:

**Path A — Counterparty sends first:** User uploads a contract they received. They need to understand it, assess risk, and prepare their response.

**Path B — User sends from template, receives back:** User started from their own template, shared it, and the counterparty returned it with redlines. They need to understand what changed and what matters.

Both paths land on the same workflow: **a document is on your desk and you need to figure out what's in it, what's risky, and what to do about it.**

The AI activates at this moment — not before, not after. It meets the user exactly where they already are.

---

## Feature Set

### Tier 1: Single-Document Analysis (Immediate Value)

These require no prior data, no setup, no configuration. They work on the first document, first session. **Every feature in Tier 1 operates on a single document only — no external context, no other documents, no templates.**

---

#### F1. Redline Triage

**The primary aha moment.**

When a redlined document is opened, instead of scrolling through dozens of changes, the user sees a structured summary that categorises every change:

| Category | Description | Example |
|---|---|---|
| **Needs review** | Substantive changes outside normal range | Indemnity cap removed entirely |
| **Standard** | Typical negotiation positions, low risk | "Reasonable efforts" → "commercially reasonable efforts" |
| **Cosmetic** | Formatting, numbering, defined term capitalisation | Section renumbering, "Company" → "the Company" |

**How it works:**
- AI analyses every tracked change (InsertionMark / DeletionMark) in the document
- Each change is classified by: legal significance, deviation from common market positions, and structural impact on the contract
- Changes are grouped and counted: "3 need review · 9 standard · 12 cosmetic"
- User can click into any group to see the individual changes with one-line explanations

**What it replaces:** The manual first pass where a lawyer reads every change to build a mental model of what matters. This is 30–60 minutes of work compressed into 10 seconds.

**User story:**
> As an in-house lawyer, when I open a contract that came back with redlines, I want to immediately see which changes need my attention so I can skip the noise and focus on what matters.

**Acceptance criteria:**
- [ ] Every tracked change in the document is classified into exactly one category
- [ ] Summary counts are shown before the user starts scrolling
- [ ] Clicking a category filters/highlights those changes in the document
- [ ] Each change has a one-line explanation of what it does and why it's in that category
- [ ] Classification runs in under 10 seconds for contracts up to 50 pages
- [ ] No false negatives in "needs review" — when in doubt, escalate to that category

---

#### F2. Clause-by-Clause Risk Breakdown

Structured analysis of every substantive clause in the contract: what it does, what's standard, what's unusual, what's missing.

**How it works:**
- AI identifies discrete clauses (indemnification, limitation of liability, IP assignment, termination, confidentiality, etc.)
- For each clause: one-line summary of what it says, risk assessment (standard / unusual / aggressive / missing), and what makes it notable
- Clauses are sorted by risk level — highest risk first

**What it replaces:** The mental model a lawyer builds while reading. Experienced lawyers do this instinctively but it takes time. Junior lawyers miss things. This externalises it.

**User story:**
> As an in-house lawyer reviewing a new vendor agreement, I want a structured breakdown of every clause's risk level so I can prioritise my review and catch things I might miss on a manual read.

**Acceptance criteria:**
- [ ] AI identifies and labels all substantive clauses in the document
- [ ] Each clause has: a plain-language summary, a risk rating, and a brief rationale
- [ ] Clauses are presented in risk-priority order (highest risk first)
- [ ] Clicking a clause scrolls/highlights the relevant text in the document
- [ ] Works on uploaded documents (not just documents authored in Pact)

---

#### F3. One-Sided Language Detection

Flag clauses where rights, obligations, or protections disproportionately favour one party.

**How it works:**
- AI identifies structural asymmetry: unilateral vs. mutual obligations, different notice periods, different termination rights, different liability exposure
- Each flagged clause explains the asymmetry concretely: "Indemnification is unilateral — only you indemnify them, not the reverse"

**What it replaces:** The experienced lawyer's instinct for "this feels one-sided." Makes that instinct systematic and explicit.

**User story:**
> As a lawyer reviewing a counterparty's first draft, I want to instantly see where the language favours them so I know which clauses to push back on.

**Acceptance criteria:**
- [ ] Asymmetric clauses are flagged with a clear explanation of the imbalance
- [ ] Distinction between intentionally asymmetric (e.g., supplier warranties) and unexpectedly asymmetric
- [ ] Suggested mutual alternatives where applicable

---

#### F4. Missing Clause Detection

Identify clauses that are absent but typical for this contract type.

**How it works:**
- AI infers the contract type (NDA, SaaS agreement, vendor agreement, employment, etc.)
- Compares present clauses against what's expected for that type
- Flags gaps: "This NDA has no non-solicitation provision," "No data protection clause," "No limitation of liability"

**What it replaces:** The checklist a lawyer runs through mentally. Especially valuable for less experienced reviewers who don't yet have an instinct for what should be there.

**User story:**
> As a lawyer reviewing a contract, I want to be alerted to important clauses that are missing so I don't overlook gaps that could expose us.

**Acceptance criteria:**
- [ ] Contract type is inferred (or user can specify/override)
- [ ] Missing clauses are listed with an explanation of what they typically cover and why they matter
- [ ] Distinction between "commonly included" and "strongly recommended" gaps
- [ ] No false positives for contract types where certain clauses are genuinely unusual

---

#### F5. Plain English Translation

On-demand, clause-level translation of legal language into plain language.

**How it works:**
- User clicks/hovers on any clause
- AI provides a 1–2 sentence plain English summary of what the clause actually means in practical terms
- Not a legal opinion — a translation. "This means if they breach the contract, the most you can recover is what you paid them in the last 12 months."

**What it replaces:** Asking legal to "explain this clause" in meetings. Waiting for a response. Misunderstanding legalese and making incorrect business decisions.

**User story:**
> As a sales VP reviewing a vendor agreement before signing, I want to understand what each clause means in plain English so I can make informed decisions without waiting for legal to translate.

**Acceptance criteria:**
- [ ] Any clause or sentence can be selected for translation
- [ ] Translation is in plain, jargon-free English
- [ ] Translation is accurate to the legal meaning (not oversimplified to the point of being wrong)
- [ ] Response appears inline or in a tooltip — not in a separate panel that breaks flow
- [ ] Works for selected text ranges, not just pre-identified clauses

---

#### F6. Obligation Extraction

Structured extraction of everything the user's party must do under the contract.

**How it works:**
- AI scans the full document and extracts every obligation, deadline, condition, and deliverable that applies to the user's party
- Outputs a structured list grouped by type: payment terms, compliance requirements, reporting obligations, notice periods, renewal/termination windows, deliverables
- Each obligation includes: the source clause reference, the deadline or trigger (if any), and the consequence of non-compliance (if stated)

**Why this is high-value for fintech:** Regulated companies must track compliance obligations (AML programs, sanctions screening, data protection, audit rights) across dozens of vendor and customer contracts. Today this is done manually in spreadsheets. One missed obligation can mean regulatory action.

**User story:**
> As a compliance officer at a fintech, I want to extract all compliance obligations from a new vendor agreement so I can track them in our compliance tool and ensure nothing is missed.

**Acceptance criteria:**
- [ ] All obligations for the user's party are extracted and categorised
- [ ] Each obligation includes: clause reference, description, deadline/trigger, consequence
- [ ] Grouped by type (payment, compliance, reporting, termination, deliverable, other)
- [ ] Exportable as structured data (JSON, CSV) for integration with external tools
- [ ] Works on contracts up to 100 pages

**Future:** Connectors to compliance platforms (AuditBoard, Vanta, Drata) and task trackers (Jira, Linear) for direct export. Not in v1.

---

#### F7. Internal Contradiction Detection

Identify clauses within the same document that conflict with each other.

**How it works:**
- AI cross-references clauses for logical contradictions, conflicting definitions, inconsistent terms, and overlapping provisions
- Each contradiction is presented as a pair: "Section 4.2 says X, but Section 9.1 says Y"

**What it replaces:** The painstaking cross-referencing that only the most thorough lawyers do on long contracts. Most contradictions are caught during disputes, not during review.

**User story:**
> As a lawyer reviewing a 40-page agreement, I want to be alerted to internal contradictions so I can resolve them before signing rather than discovering them during a dispute.

**Acceptance criteria:**
- [ ] Contradictions are presented as explicit pairs with clause references
- [ ] Explanation of how the clauses conflict
- [ ] Works across the full document, not just adjacent sections
- [ ] Prioritised by severity (material contradiction vs. minor inconsistency)

---

### Tier 1.5: Multi-Document Analysis (Requires External Context)

These features analyse a single contract BUT require a second document or external input as a reference point. They don't need historical memory — just a comparison target.

**Depends on:** Tier 1 pipeline + additional data model work (template selection, term sheet upload, multi-doc selection UI).

---

#### F8. Template Comparison (Semantic Diff)

Compare an inbound document against the user's own template — not word-level diff, but semantic analysis of what changed in meaning.

**How it works:**
- User designates a template (their standard NDA, MSA, etc.)
- When reviewing a counterparty's version, AI compares clause-by-clause: what was kept, what was weakened, what was strengthened, what was added, what was removed
- Output is a structured comparison: "They kept your IP assignment clause but added a carve-out for pre-existing IP" rather than a raw text diff

**What it replaces:** Manually comparing two documents side-by-side and interpreting the meaning of every change. Word-level diffs show WHAT changed; semantic diffs show WHY it matters.

**User story:**
> As a lawyer who sent our standard MSA to a vendor, when their markup comes back I want to see a semantic summary of how their version deviates from our template so I can focus on meaningful departures rather than reading a raw diff.

**Acceptance criteria:**
- [ ] Comparison is clause-level, not word-level
- [ ] Each deviation has a plain-language explanation of the impact
- [ ] Deviations categorised: weakened, strengthened, added, removed, restructured
- [ ] Works when the counterparty has restructured or renumbered sections
- [ ] Template can be selected from user's existing contracts in Pact

---

#### F9. Negotiation Prep Sheet

One-click summary: the top issues to push back on, ranked by impact, with context.

**How it works:**
- Aggregates outputs from triage, risk breakdown, one-sided language detection, and missing clause detection
- Produces a single prioritised list: "Here are the 5 things you should raise, in order of importance"
- Each item includes: what the issue is, why it matters, and what a reasonable counter-position looks like

**What it replaces:** The notes a lawyer scribbles before a negotiation call. The mental preparation that takes 30 minutes and produces an unstructured list.

**User story:**
> As a lawyer preparing for a negotiation call in 15 minutes, I want a ranked list of the key issues in this contract with suggested positions so I can walk into the call prepared.

**Acceptance criteria:**
- [ ] Issues ranked by impact / risk
- [ ] Each issue includes: clause reference, plain-language description, and suggested counter-position
- [ ] Exportable / printable as a single page
- [ ] Generates in under 15 seconds

---

#### F10. Term Sheet vs. Contract Gap Analysis

Compare agreed deal terms against the actual contract language.

**How it works:**
- User uploads or pastes the term sheet / deal memo / email summary of agreed terms
- AI compares each agreed term against the contract: matches, deviations, and omissions
- Flags discrepancies: "Term sheet says exclusive license. Contract says non-exclusive."

**User story:**
> As a lawyer finalising a contract, I want to verify that the drafted language matches what we agreed in the term sheet so I catch any deviations before signing.

**Acceptance criteria:**
- [ ] Each term sheet item is mapped to the corresponding contract clause
- [ ] Matches, deviations, and missing items are clearly distinguished
- [ ] Deviations explain the difference and its significance
- [ ] Works with unstructured term sheet formats (not just tables)

---

#### F11. Multi-Contract Consistency Check

Compare terms across multiple active contracts for internal consistency.

**How it works:**
- User selects 2+ contracts (e.g., three vendor agreements being negotiated this quarter)
- AI compares key terms across them: indemnity caps, liability limits, payment terms, termination provisions
- Flags inconsistencies: "Vendor A gets net-60 payment terms but Vendor B gets net-30 for the same service category"

**User story:**
> As a GC overseeing multiple vendor negotiations, I want to ensure we're not giving one vendor materially better terms than another for no reason.

**Acceptance criteria:**
- [ ] Key terms extracted and compared across selected contracts
- [ ] Inconsistencies flagged with clause references from each contract
- [ ] Works with 2–10 contracts
- [ ] Comparison accounts for contract type (doesn't flag expected differences between an NDA and an MSA)

---

### Tier 2: Memory-Powered Features (Builds Over Time)

These features require accumulated deal history. They represent the long-term moat.

**Depends on:** Phase 7 AI pipeline (clause classification, NegotiationRecord, pgvector)

---

#### F12. Historical Position Surfacing

As the user navigates a clause, Pact surfaces what their org has done with this clause type before.

**What the user sees (in the AI panel):**
> **Indemnification — Your org's history**
> - Standard position: mutual indemnity, capped at 2x annual fees
> - Accepted uncapped indemnity: 1 time (Acme Corp, Jan 2026 — board-approved exception)
> - Rejected uncapped indemnity: 4 times (pushed to cap successfully in 3/4)
> - Typical fallback: mutual cap at contract value

**User story:**
> As a lawyer reviewing an indemnity clause, I want to see how my organisation has handled this clause type in past deals so I can negotiate consistently and learn from what's worked.

---

#### F13. AI-Suggested Counter-Proposals

Based on historical patterns, suggest specific counter-language that has worked before.

> "You've accepted this limitation of liability language 4/5 times when the cap was raised from 1x to 2x fees. Suggest proposing: 'aggregate liability shall not exceed two times the fees paid in the preceding 12-month period.'"

---

#### F14. Concession Tracking

Track what's been conceded across a single negotiation to inform strategy.

> "In this negotiation you've already conceded on governing law (accepted Delaware instead of your standard California) and extended the non-compete from 12 to 18 months. Consider holding firm on the remaining points."

---

#### F15. Counterparty Intelligence

Per-counterparty patterns across all deals.

> "Acme Corp — 6 past deals. They always push on IP assignment (accepted your position 2/6 times). They've never pushed back on indemnity caps. Average negotiation: 2.3 rounds."

---

#### F16. Post-Signature Learning Loop

Every signed contract feeds the memory engine automatically. No manual tagging or categorisation — the AI indexes clause positions, outcomes, and patterns. The system gets smarter with every deal.

---

### Cold Start Strategy

For Tier 2 features to be useful, there needs to be data. Three approaches, layered:

| Strategy | Effort | Signal Quality | When |
|---|---|---|---|
| **Template inference** (default) | Zero — automatic | Good baseline | From day one |
| **Playbook upload** | Low — one document | Good for orgs that have one | During onboarding |
| **Historical backfill** | Medium — upload 5–10 contracts | Best | Optional power-user flow |

**Template inference** is the default: if the user starts from their own template, Pact treats that as their standard position. Deviations from it are the risk surface. No extra work required.

---

## UX Design

### Core Principle: Progressive Disclosure

AI insights are layered, not dumped. The user controls how deep they go.

**Level 0 — Ambient signals:** Subtle indicators in the document margin. Colored dots, small icons. Glanceable. Always present but never loud. The document stays clean.

**Level 1 — One-line insight:** Click or hover on a signal. A compact tooltip or card appears with a one-line explanation: "Unilateral indemnity — favours counterparty." Enough to decide whether to dig deeper.

**Level 2 — Full analysis:** Click through to the AI panel (left side) for complete context: risk breakdown, historical positions (when available), suggested counter-language, related clauses.

### Spatial Layout

```
[AI Panel]  |  [Document]  |  [Annotations Panel]
  left          center          right
  collapsed     always full     comments/redlines
  by default    width           current behavior
```

**Right panel** — unchanged. Comments and redlines. Human conversation about the contract.

**Left panel** — AI insights. Machine analysis. Collapsed by default. Opens in two modes:

1. **Triage mode** — when a redlined doc is first opened. Full triage summary, clause cards, risk overview. This is the "first look" experience.
2. **Context mode** — as you navigate the document. The panel updates based on cursor position, showing relevant insights for the current clause. This is the "working" experience.

**Why left vs. right matters:** Human conversation (annotations) and machine analysis (AI) are different information types. Putting them in different spatial locations prevents confusion about what's a comment from a colleague vs. what's an AI observation. The right panel is negotiation. The left panel is research.

### Inline Signals (Level 0)

Subtle marks in the left margin of the document, aligned with the relevant clause:

| Signal | Meaning | Visual |
|---|---|---|
| Red dot | Needs review — high risk or unusual | Small filled circle |
| Amber dot | Worth noting — moderate risk or one-sided | Small filled circle |
| Green dot | Standard — low risk | Small filled circle (or absent — only show what needs attention) |
| Gap icon | Missing clause detected | Small outline icon |
| Conflict icon | Internal contradiction | Small warning icon |

Design constraint: signals must not be confused with tracked changes (green InsertionMark / red DeletionMark) or comment marks (blue/amber highlights). They live in the margin, not inline.

### Triage Landing View

When a document with redlines is opened and AI analysis is available:

A summary bar appears above the document (or as the initial state of the left panel):

```
AI Review Complete
3 need review · 9 standard · 12 cosmetic
[Start Review →]
```

Clicking "Start Review" opens the left panel in triage mode with cards for the "needs review" items. The user works through them, then moves to "standard" if they want, ignoring "cosmetic."

This is the aha moment. The first 10 seconds with the product.

### Clause Cards (in AI Panel)

Each flagged clause is a card in the left panel:

```
┌─────────────────────────────────────┐
│ ⚠ Indemnification (Section 8.2)     │
│                                     │
│ Unilateral — only you indemnify     │
│ them. No mutual obligation.         │
│                                     │
│ Risk: High · One-sided              │
│                                     │
│ [View in document]  [Expand ▾]      │
└─────────────────────────────────────┘
```

Expanding shows:
- Full plain-English explanation
- What's standard for this clause type
- Suggested counter-position (generic in Tier 1, memory-powered in Tier 2)
- Historical org position (Tier 2 only)

### Obligation View

Not inline annotations — a structured table accessible from the AI panel or as a separate view:

```
Obligations extracted: 14

Payment (3)
├─ Net-30 payment on all invoices (Section 4.1)
├─ Late fee of 1.5%/month (Section 4.3)
└─ Annual price adjustment per CPI (Section 4.7)

Compliance (4)
├─ Maintain AML program per Section 5.5 (ongoing)
├─ Provide compliance records on request (Section 5.6)
├─ Notify of sanctions list changes within 5 days (Section 5.9)
└─ Annual audit right — must accommodate within 30 days (Section 12.1)

Reporting (2)
├─ Quarterly activity report (Section 7.2)
└─ Incident notification within 24 hours (Section 7.5)

[Export CSV]  [Export JSON]
```

Future: "Push to AuditBoard" / "Create Jira tickets" buttons.

---

## Metrics

### North Star

**Review time reduction:** Time from opening a redlined contract to completing first-pass review. Target: 60%+ reduction vs. manual review (measured by time-to-first-action on each flagged change).

### Adoption Metrics

| Metric | What it measures | Target (6 months post-launch) |
|---|---|---|
| AI feature activation rate | % of contract opens where user views AI analysis | > 70% |
| Triage engagement | % of users who interact with triage (click into a category) | > 50% |
| Obligation export rate | % of obligation extractions that are exported | > 20% |
| Return usage | % of users who use AI features on 2nd+ contract | > 60% |

### Quality Metrics

| Metric | What it measures | Target |
|---|---|---|
| Triage accuracy (needs review) | % of "needs review" items that the user actually engages with | > 80% |
| False negative rate | % of changes the user flags that AI classified as "standard" or "cosmetic" | < 5% |
| Plain English accuracy | User rating of translation correctness (thumbs up/down) | > 90% approval |
| Obligation completeness | % of obligations found by AI vs. manual extraction (sampled) | > 95% |

### Business Metrics

| Metric | What it measures |
|---|---|
| Conversion from free → paid | Does AI feature access drive upgrades? |
| Expansion within org | Do more team members adopt after one person uses AI? |
| Retention at 90 days | Are AI-active users retained at higher rates? |
| NPS delta | NPS of AI users vs. non-AI users |

---

## Technical Architecture (High-Level)

See `docs/features/ai/tdd.md` for the full technical design. Key decisions summarised here.

### Decisions

| Decision | Choice |
|---|---|
| Runtime | `apps/web` API routes (no separate service) |
| Trigger | On demand (user clicks "AI Review") |
| Delivery | SSE streaming (results appear progressively) |
| Prompt strategy | One Claude API call per feature, run in parallel |
| LLM provider | Claude API direct (Anthropic SDK) |
| Caching | Postgres `contract_ai_analyses` table |
| Schema validation | Zod from day one (typed result per feature) |
| Doc format for Claude | Tiptap JSON → structured Markdown with inline redline/comment annotations |
| Cache invalidation | SHA-256 content hash of document + redline statuses |

### Pipeline

```
User clicks "AI Review"
    │
    ▼
Extract: Tiptap JSON + redlines + comments → structured Markdown
    │
    ▼
Check cache: (contractId, contentHash, feature) → hit or miss
    │
    ▼
For cache misses: parallel Claude API calls (one per feature)
    │
    ├─→ triageRedlines()         ─┐
    ├─→ assessClauseRisk()        │  parallel, SSE streamed
    ├─→ detectOneSided()          │  as each completes
    └─→ detectMissingClauses()   ─┘
    │
    ▼
Validate results (Zod) → cache in Postgres → stream to frontend
```

On-demand features (obligations, contradictions, translation) run separately when the user requests them.

---

## Privacy and Security

- **No cross-org data leakage:** AI analysis for Org A never includes data from Org B. Memory features are strictly scoped to the user's org.
- **No training on user data:** Contracts are never used to train models. Claude API's data retention policies apply. This must be clearly communicated.
- **Audit trail:** Every AI analysis run is logged (who triggered it, when, which document version, what was returned). Available to org admins.
- **PII handling:** Obligation extraction and clause analysis may surface PII (names, amounts, dates). These are shown only to authorised users per existing access controls.

---

## Rollout Plan

### Phase 7a: Tier 1 — Single-Document Analysis

**Priority order:**

| Order | Feature | Rationale |
|---|---|---|
| 1 | F1: Redline Triage | Aha moment. Proves the value prop in 10 seconds. |
| 2 | F2: Clause Risk Breakdown | Natural companion to triage. Same pipeline. |
| 3 | F3: One-Sided Language Detection | High signal, quick win. |
| 4 | F4: Missing Clause Detection | High value, straightforward. |
| 5 | F5: Plain English Translation | Widens user base beyond lawyers. |
| 6 | F6: Obligation Extraction | High value for fintech compliance. |
| 7 | F7: Contradiction Detection | Cross-reference within single doc. |

### Phase 7b: Tier 1.5 — Multi-Document Analysis

| Order | Feature | Rationale |
|---|---|---|
| 8 | F8: Template Semantic Diff | Requires template selection in data model. |
| 9 | F9: Negotiation Prep Sheet | Aggregation of Tier 1 outputs + suggested counter-positions. |
| 10 | F10: Term Sheet Gap Analysis | Requires term sheet upload flow. |
| 11 | F11: Multi-Contract Consistency | Requires multi-doc selection UI. |

### Phase 7c: Memory Pipeline

Build the NegotiationRecord model, clause classification taxonomy, and pgvector storage. Every signed contract feeds the pipeline. Cold start bridges (template inference, playbook upload, historical backfill) ship here.

### Phase 8: Tier 2 — Memory-Powered

F12–F16. Depends on accumulated deal data from Phase 7c. Features roll out as the memory engine has enough data to be useful.

---

## Out of Scope (Phase 7a)

- **Multi-document features** (template diff, term sheet gap analysis, multi-contract consistency) — deferred to Phase 7b. Tier 1 is single-document only.
- **Negotiation prep sheet** — requires Tier 1 outputs + suggested counter-positions. Deferred to Phase 7b.
- **Auto-accept "safe" redlines** — AI advises, human decides. No automated actions on the document.
- **AI-generated contract drafts** — analysis and suggestions only, not generation from scratch.
- **External integrations** (AuditBoard, Jira, Slack) — export as structured data is v1; direct connectors are future.
- **Real-time AI during editing** — analysis runs on saved document state, not on every keystroke.
- **Multi-language support** — English contracts only in v1.
- **Regulatory-specific analysis** (GDPR Article mapping, SOX compliance checking) — generic obligation extraction covers this partially; domain-specific modules are future.
- **Mobile AI UX** — mobile is read-only (per Phase 5 decision). AI features are desktop only.

---

## Open Questions

1. **Pricing model:** Are AI features part of the base plan or a paid add-on? Usage-based vs. flat rate?
2. **Confidence indicators:** Should the AI show confidence levels ("80% sure this is standard")? Or does that create more anxiety than clarity?
3. **Feedback loop:** How does a user correct the AI? Thumbs up/down? Override the classification? Does this feed back into the model?
4. **Concurrent analysis:** If two users open the same contract, do they see the same AI analysis or can they get different views?
5. **Offline / export:** Can AI analysis be exported as a PDF report for sharing with stakeholders who don't have Pact accounts?
