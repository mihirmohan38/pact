# AI Features Vision

> Living document capturing Pact's AI feature set and UX direction.
> Last updated: 2026-03-07

---

## Core Thesis

The contract negotiation process today is manual, repetitive, and relies on institutional knowledge that lives in lawyers' heads. Pact's AI compresses hours of careful reading into seconds of structured insight — and over time, builds an organizational memory that makes every deal faster than the last.

**Day-one value (no memory needed):** Structured analysis that replaces manual reading.
**Long-term moat:** Per-org + per-lawyer + per-clause negotiation memory.

---

## Entry Points

Two paths that converge on the same moment:

1. **Upload a counterparty's doc** — they sent you something, you need to understand it.
2. **Send from your template, receive back with redlines** — you started the deal, changes came back.

Both land on the same workflow: a redlined doc is on your desk, and you need to figure out what changed and what matters.

---

## AI Features

### Tier 1: Zero-history, immediate value

These require no prior data, no setup, no memory. Value from first session.

#### 1. Redline Triage
When a redlined doc comes in, instead of scrolling through 40+ changes, surface a structured summary:
- **Needs review** — changes outside normal range or structurally significant
- **Standard** — typical negotiation positions, low risk
- **Cosmetic** — formatting, numbering, defined term capitalization

This is the **primary aha moment**. Compression of attention is the value prop.

#### 2. Clause-by-Clause Risk Breakdown
Structured analysis of every clause: what it does, what's standard vs. unusual, what's missing. Lawyers do this mentally on every deal — Pact externalizes it instantly.

#### 3. One-Sided Language Detection
Flag clauses that disproportionately favor one party. Structurally analyzable:
- "This indemnity is unilateral, not mutual."
- "Termination gives them 30 days notice but gives you 90."
- "Non-compete applies only to you, not to them."

#### 4. Missing Clause Detection
Identify what's absent relative to what's typical for this contract type:
- "This NDA has no non-solicitation."
- "No limitation of liability clause."
- "No data protection / DPA provisions."

Gaps are often more dangerous than bad language and easy to miss.

#### 5. Plain English Translation
Hover or click on any clause, get a one-liner of what it actually says in plain language. Essential for:
- Junior lawyers still building pattern recognition
- Business stakeholders (sales VPs, founders) who need to sign off but aren't lawyers
- Cross-functional reviews where legal jargon slows everyone down

#### 6. Obligation Extraction
"Here's everything YOU have to do under this contract." Structured list of:
- Deadlines and notice periods
- Deliverables and milestones
- Payment terms and triggers
- Reporting / compliance requirements
- Renewal and termination windows

**High value for fintech compliance teams** (AML, sanctions, privacy obligations). Future: connectors to compliance tools (AuditBoard, Vanta, Drata, etc.) for easy export of extracted obligations.

#### 7. Internal Contradiction Detection
Cross-reference within a single document:
- "Section 4.2 says termination requires 30 days notice but Section 9.1 says either party can terminate immediately for convenience."
- "Definition of 'Confidential Information' in Section 1 conflicts with carve-out in Section 7.3."

Long contracts accumulate contradictions through multiple rounds of edits.

#### 8. Template Comparison (Semantic Diff)
Compare inbound doc against your starting template — not word-level diff, but semantic:
- "They kept your IP assignment but weakened it by adding a carve-out for pre-existing IP."
- "Limitation of liability changed from mutual to one-sided."
- "Payment terms shifted from net-30 to net-60."

#### 9. Negotiation Prep Sheet
One-click export: the top issues to push back on, ranked by impact, with suggested counter-language. A lawyer's first-pass review compressed into 30 seconds. They still decide — but the prep work is done.

#### 10. Term Sheet vs. Contract Gap Analysis
Compare agreed deal terms against what the drafted contract actually says:
- "Term sheet said exclusive license. Draft says non-exclusive."
- "Agreed cap of $1M. Contract says uncapped."

Catches bait-and-switches and drafting errors before they become signed obligations.

#### 11. Multi-Contract Consistency
Upload multiple contracts from the same period — Pact flags where you're giving Vendor A better terms than Vendor B for no reason. Cross-doc analysis, no history needed.

---

### Tier 2: Memory-powered (builds over time)

These features improve with every deal. Per-org + per-lawyer + per-clause memory.

#### 12. Historical Position Surfacing
As you navigate a clause, Pact shows:
- Your org's standard position on this clause type
- What you've accepted / rejected in past deals
- What worked as counter-language

> "You accepted similar indemnity language from Acme last quarter but pushed back on it with 3 other vendors. Your typical fallback: mutual cap at 2x fees."

#### 13. Pattern-Based Counter-Proposals
Suggest counter-language grounded in what's actually worked before:
- "You've accepted this language 4/5 times when the cap was raised to 2x. Suggest that as a counter."

#### 14. Concession Tracking
Track what you've given ground on across a single negotiation:
- "You've already conceded on governing law and liability cap. Pushing back here preserves your leverage."

#### 15. Counterparty Intelligence
Per-counterparty patterns:
- "Acme always pushes on IP assignment. They've accepted mutual indemnity every time."
- "This firm's standard playbook uses aggressive termination for convenience — expect it."

#### 16. Post-Signature Learning Loop
Every signed contract feeds back into the memory engine:
- Positions, fallbacks, red lines, outcomes — all indexed
- System gets smarter per-org, per-counterparty, per-clause-type
- Reinforces what worked, flags what didn't

---

### Tier 3: Cold Start Bridges

Solve the "no history yet" problem for Tier 2 features.

#### A. Playbook Upload
Org uploads their negotiation playbook (many legal teams have these). AI extracts clause-level positions as a baseline.

#### B. Template Inference
If they start from their own template, Pact treats that as the "standard position." Deviations from it ARE the risk surface. Zero extra work.

#### C. Historical Backfill
Upload 5-10 past signed contracts. AI extracts patterns: what they typically accept, reject, counter on. Richest signal, more onboarding friction.

**Default strategy:** B is automatic, A is power-user onboarding, C is the long game.

---

## UX Vision

### Design Constraints
- Must not be overwhelming — lawyers are conservative adopters
- Familiarity drives initial adoption; uniqueness drives retention
- A human still reviews everything — AI advises, human decides
- Current layout: document center, comments/redlines on right panel

### Current State (from screenshot)
- Right panel shows chronological list of comments and redlines
- Each annotation shows author, date, and the add/delete action
- Accept/reject controls inline on each redline
- Standard Google Docs-style layout

### UX Principles for AI

#### 1. Progressive Disclosure
Don't dump everything at once. Surface signals first, details on demand:
- **Level 0:** Subtle inline indicators (dots, underlines, margin marks)
- **Level 1:** One-line summary on hover or click
- **Level 2:** Full analysis in a panel or expanded view

#### 2. Signals, Not Conversations
AI insights are not comments. They don't belong in the comment thread. They're a different information type — ephemeral, computed, not part of the negotiation record. They need their own visual language.

#### 3. Context-Aware, Cursor-Driven
The AI panel should respond to where you are in the document. As you navigate clauses, relevant insights surface automatically. No need to ask — the system anticipates.

#### 4. Compression First
The highest-value AI interaction is triage: "of these 40 changes, here are the 3 that matter." Lead with compression, expand into detail.

### UX Ideas to Explore

#### Reimagining the Right Panel
Currently: chronological list of comments/redlines.
Opportunity: The right panel could be **mode-switchable**:
- **Annotations mode** (current) — comments and redlines
- **AI Review mode** — triage view, clause analysis, risk signals
- **Memory mode** — historical positions, precedent, counter-suggestions

Or: split the space — annotations stay right, AI lives left (mirroring the "two counsel" mental model: your notes on one side, your research on the other).

#### Inline Signals
Lightweight marks in the document margins or inline:
- Color-coded dots for risk level (green/amber/red)
- Small icons for specific insight types (one-sided, missing, contradicts)
- These don't take space — they're glanceable. Click to expand.

#### The Triage Landing Page
When a redlined doc opens, before you're in the editor, show a summary screen:
- "14 changes: 3 need review, 6 standard, 5 cosmetic"
- Click into any category to see the grouped changes
- "Start reviewing" drops you into the editor with AI annotations pre-loaded

#### Clause Cards
Instead of a wall of text, the AI review mode could show **cards** — one per flagged clause. Each card has:
- Clause reference and one-line summary
- Risk level
- What's unusual about it
- Suggested action
- Expand for full analysis + memory/precedent

#### Obligation Dashboard
Extracted obligations shown not as inline annotations but as a **structured table or board**:
- Grouped by type (payment, compliance, reporting, termination)
- Filterable, exportable
- Future: push to external tools (AuditBoard, Jira, etc.)

---

## Integration Opportunities (Future)

| Integration | Purpose |
|---|---|
| AuditBoard / Vanta / Drata | Export extracted compliance obligations |
| Jira / Linear | Create tasks from contract obligations |
| Slack | Notify team when AI flags high-risk changes |
| DocuSign / Dropbox Sign | Signature workflow after negotiation |
| CRM (HubSpot / Salesforce) | Link contracts to deals, auto-populate counterparty context |

---

## Open Questions

1. **How aggressive should triage be?** Could we auto-group "safe" redlines and only surface ones needing judgment? Or does that feel like the tool is making decisions?
2. **Where does AI output live in the document lifecycle?** Are AI annotations ephemeral (disappear after review) or persistent (become part of the audit trail)?
3. **How do we handle disagreement?** When the AI says "this is standard" but the lawyer disagrees — how does that feedback loop work?
4. **Connector prioritization:** Which compliance/workflow integrations matter most for fintech buyers?
5. **Left panel vs. right panel vs. overlay:** What's the right spatial model for AI insights relative to annotations?
6. **Mobile / tablet:** Do lawyers review on mobile? Does the AI UX need to degrade gracefully?

---

## Build Sequence (Tentative)

| Priority | Feature | Rationale |
|---|---|---|
| P0 | Redline Triage (inbound doc analysis) | Aha moment, zero setup, immediate value |
| P0 | Clause risk breakdown | Pairs with triage, same AI pipeline |
| P1 | One-sided language detection | Quick win, high signal |
| P1 | Missing clause detection | High value, straightforward |
| P1 | Plain English translation | Widens user base beyond lawyers |
| P1 | Obligation extraction | High value for fintech compliance |
| P2 | Template semantic diff | Requires template concept in data model |
| P2 | Contradiction detection | Cross-reference within single doc |
| P2 | Negotiation prep sheet | Aggregation of P0/P1 outputs |
| P3 | Historical position surfacing | Requires memory engine (Phase 7) |
| P3 | Counter-proposal suggestions | Requires memory engine |
| P3 | Concession tracking | Requires per-negotiation state |
| P3 | Counterparty intelligence | Requires cross-deal memory |
| P4 | External integrations | AuditBoard, Jira, Slack, etc. |
