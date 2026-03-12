# PRD — AI Contract Review (Plain Document Analysis)

**Feature:** Contract Review — risk analysis, one-sided detection, missing clauses, suggested redlines
**Status:** v1.0 complete
**Depends on:** Phase 7a AI pipeline (triage — built, uncommitted), Phase 4 (Redlines)
**Related:** `docs/features/ai/prd.md` (parent AI PRD), `docs/features/ai/tdd.md` (parent TDD)

---

## Problem

When a contract lands on a lawyer's desk for the first time — no redlines, no comments, just a raw document — they must read every clause, assess risk, identify gaps, and figure out what to push back on. This takes 30-60 minutes per contract and depends entirely on the lawyer's experience and memory.

The existing triage feature (Phase 7a) solves the **redlined document** case: "what changed and does it matter?" But it doesn't help with the **first-look** case: "what's in this contract and what's dangerous?"

Generic AI tools (ChatGPT, Claude directly, the `evolsb/claude-legal-skill`) can analyze contracts, but they produce markdown reports the user must manually cross-reference with the document. There's no connection between the AI's analysis and the editor where the user actually works.

**The gap:** Analysis → action. The AI says "change the liability cap from 3 months to 12 months" — but the user still has to find that clause, select the text, delete it, and type the replacement. Every one of those steps is friction that reduces the value of the analysis.

---

## Vision

One-click contract review that produces **actionable findings anchored to exact document positions**, with suggested replacement language that can be **applied as tracked changes** in a single click.

The USP is not the analysis quality (Claude is Claude — any tool using Claude gets similar quality). The USP is the **tight loop between analysis and action**:

| Layer | "Just use Claude" | Pact Contract Review |
|---|---|---|
| Input | Copy-paste text, lose structure | Native Tiptap JSON — exact clause boundaries, headings, tables |
| Output | Prose report you read | Structured findings anchored to exact positions, one-click Apply |
| Context | Stateless | Party-aware, cache-aware, eventually memory-powered |
| Action | Read report → alt-tab → find clause → manually edit | Finding card → click Apply → redline created in-place |
| Workflow | Separate from editing tool | Embedded in the editor where you negotiate |
| Persistence | Gone when you close the tab | Cached, versioned, trackable over time |

---

## Users

Same as parent PRD (`docs/features/ai/prd.md`):
- **Primary:** In-house counsel at growth-stage companies (1-5 person legal teams)
- **Secondary:** Business stakeholders who review/approve contracts but aren't lawyers
- **Tertiary:** SMB founders acting as their own legal team

---

## Entry Point

### Primary: AI Review Button

An "AI Review" button in the editor toolbar. User clicks when ready. No auto-triggering, no surprise API costs.

### Secondary: First-Time Popup

On first contract open (per user), a non-intrusive popup appears:

> "Run AI Review to identify risks and get suggestions"
> [Run AI Review] [Not now]
> ☐ Don't show this again

The popup respects the "don't show again" preference (stored in user settings or localStorage). If unchecked, it appears on each new contract until the user either runs a review or checks the box.

### Cached Results

On subsequent visits, if cached results exist for the current document version, the AI Review tab shows them immediately (via `GET /ai/cached`). No re-analysis needed.

---

## Feature Set (v1)

### Core 4 Analysis Dimensions

All run in a **single Claude API call** with adaptive thinking. One prompt, one response, structured JSON output.

#### 1. Clause-by-Clause Risk Breakdown

For every substantive clause: what it does, risk level (critical/notable/informational), what's unusual, and market standard comparison.

**Output per clause:**
- Severity: critical / notable / informational
- Category: risk / one_sided / missing / vague / consistency
- Finding: what's wrong (one line)
- Rationale: why it matters
- Market standard: what's normal for this contract type
- Negotiability: high / medium / low / none
- Current language: exact quote from the document (anchored via ¶ marker)
- Suggested replacement language
- Fallback language (compromise position)

#### 2. One-Sided Language Detection

Flag clauses where rights, obligations, or protections disproportionately favor one party. Each finding includes:
- Which party is favored
- The specific asymmetry ("indemnification is unilateral — only you indemnify them")
- Suggested mutual alternative

#### 3. Missing Clause Detection

Identify clauses absent but typical for the detected contract type:
- What clause is missing
- Importance: critical / recommended / optional
- What it typically covers
- What could go wrong without it
- Suggested clause language
- Where to insert it (insertAfter ¶ anchor)

#### 4. Pre-Signing Alerts

Quick-scan checklist (from the legal skill's pre-review pattern):
- Blank fields: "$X", "TBD", "[amount]", "____" placeholders
- Missing exhibits: referenced schedules/exhibits not attached
- Signature status: draft or already executed
- Internal consistency: definition mismatches, cross-reference errors

### Reviewed & Acceptable

Every clause that the AI deems fine is listed in a collapsed summary at the bottom of the findings: "12 clauses reviewed & acceptable ▸". Expandable to show the full list with one-line summaries. Builds confidence that the AI checked everything, not just the problems.

### Executive Summary

A 2-3 sentence overview at the top of the AI Review tab:
- Detected contract type
- Overall risk level (High / Medium / Low)
- Finding counts by severity (2 critical · 3 notable · 12 ok)
- One-line summary of the most important issues

---

## UX Design

### Panel Integration

**v1.0:** Two tabs in the existing right-side annotations panel: **Annotations | AI Review**

- Badge on AI Review tab shows count of unresolved critical/notable findings
- When AI results are cached, the badge appears on page load
- Tab switching is instant (both views rendered, toggled)
- No layout changes to the editor

**v1.1:** Add **clause focus mode** — when user clicks a clause, comment, redline, or AI finding:
- All cards related to that clause (from BOTH tabs) surface together in the panel
- Other cards blur to opacity 0.3 (but remain clickable — clicking refocuses to that clause)
- Click on document empty space or click away to exit focus mode
- Enables holistic per-clause view without needing a three-column layout

### Finding Card Anatomy

**Collapsed (default for notable/informational):**
```
┌───────────────────────────────────┐
│ 🔴 Indemnification (S.8.2)       │
│ Unilateral — only you indemnify   │
│ [Apply fix] [Dismiss]       [▸]  │
└───────────────────────────────────┘
```

**Expanded (default for critical, toggle for others):**
```
┌───────────────────────────────────┐
│ 🔴 Indemnification (S.8.2)  [▾]  │
│ Unilateral — only you indemnify   │
│                                   │
│ Why it matters:                   │
│ Converts bilateral protection     │
│ into one-sided obligation.        │
│                                   │
│ Market standard: Mutual indemnity │
│ Negotiability: High               │
│                                   │
│ Current:                          │
│ ┊ "Customer shall indemnify and   │
│ ┊  hold harmless Vendor..."       │
│                                   │
│ Suggested:                        │
│ ┊ "Each party shall indemnify the │
│ ┊  other party against..."        │
│                                   │
│ Fallback: Cap at 2x annual fees   │
│                                   │
│ [Apply fix]  [Dismiss]  [Go to ↗] │
└───────────────────────────────────┘
```

**Critical findings** start expanded. Notable/informational start collapsed.

### Navigation

**Bidirectional sync** (same pattern as existing comment ↔ annotation navigation):
- Click card → document scrolls to clause, highlights briefly (2s fade)
- Click/cursor on clause in document → finding card gets active border (left accent bar)

### Summary Bar (top of AI Review tab)

```
┌─────────────────────────────────────┐
│ SaaS Agreement      Risk: 🔴 High  │
│ 2 critical · 3 notable · 12 ok     │
│                                     │
│ One-sided vendor terms. Liability   │
│ cap and missing SLA need urgent     │
│ attention.                          │
│                             [▴ Less]│
├─────────────────────────────────────┤
│ findings below...                   │
```

Collapsible to save vertical space.

### The "Apply Fix" Flow

1. User clicks **[Apply fix]** on a finding card
2. System looks up the ¶ anchor → finds exact Tiptap node position
3. Within that node, finds `currentLanguage` text via `indexOf`
4. Scrolls to the text, highlights the matched range
5. Shows confirmation: **"Apply this change here? [Confirm] [Cancel]"**
6. On confirm:
   - Creates DeletionMark on the `currentLanguage` text
   - Creates InsertionMark with `suggestedLanguage` text
   - Creates redline record in DB, attributed to current user (AI origin tracked internally in `ai_finding_outcomes` table later)
   - Card updates to show "✓ Applied" and auto-collapses
7. On cancel: nothing changes

**For missing clause insertions:**
- AI output includes `insertAfter` ¶ anchor
- Apply scrolls to that position and shows: "Insert new clause after Section 8.2? [Confirm] [Cancel]"
- On confirm: inserts the suggested clause text as an InsertionMark after the referenced position

### Authorship Model

Applied redlines are attributed to the **current user** (not "Pact AI"). The AI origin is tracked internally for the future memory engine, but the counterparty sees it as the user's edit. This is the correct behavior — the user is responsible for accepting or modifying AI suggestions.

### Loading State

```
┌─────────────────────────────────────┐
│  🤖 Analyzing contract...           │
│  ████████████░░░░░  65%              │
│                                     │
│  Checking risks and one-sided       │
│  terms...                           │
└─────────────────────────────────────┘
```

Progress bar + rotating status messages while analysis runs. All results appear at once on completion.

### Re-Analysis

When the user edits the document after analysis, a subtle banner appears in the summary bar:

```
│ ⚠️ Doc changed since last review   │
│ [Re-analyze]                        │
```

Manual trigger only. No auto re-analysis. Stale findings remain visible but marked as potentially outdated.

### Disclaimer

Persistent, non-dismissable footer at the bottom of the AI Review tab:

> AI analysis is informational only — not legal advice. Review with qualified counsel.

Small text, subtle styling. Always visible but never intrusive.

---

## Finding Lifecycle (Auto-Resolving)

Findings have a natural lifecycle that resolves without manual cleanup:

| State | Trigger | UI | Cleanup |
|---|---|---|---|
| **Active** | Analysis complete | Card visible, actions available | — |
| **Applied** | User clicks Apply + Confirm | Card shows "✓ Applied", auto-collapses | Automatic |
| **Dismissed** | User clicks Dismiss | Card removed from view | Automatic |
| **Stale** | User edits the referenced clause | Card shows "may be outdated" badge | Auto-invalidated on re-analysis |
| **Expired** | Re-analysis produces new results | Old cards replaced by new ones | Automatic |

No manual cleanup burden. The panel starts focused (critical expanded, others collapsed) and shrinks as the user works through findings.

---

## BACKLOG: Suggestion Outcome Tracking (Phase 7c)

For the negotiation memory engine, we need to track what the user DID with each AI suggestion. This is not in v1 but the data model should be designed to support it.

**Outcomes to track per finding:**
- `applied` — clicked Apply, redline created. Link to `redlineId`.
- `applied_modified` — applied but edited the suggestion before accepting. Store both AI-suggested and user-final text.
- `dismissed` — explicitly dismissed. Could mean "not important" or "I'll handle manually."
- `ignored` — never interacted (closed panel, moved on). Weakest signal.
- `rejected` — actively disagreed (future: "thumbs down" button). Strongest negative signal.

**Challenges:**
- `ignored` is absence of action — compare findings shown vs. findings interacted with at session/panel close
- `applied_modified` requires diffing AI suggestion vs. final accepted redline text (fuzzy match)
- Finding stability across re-analyses — need stable identity strategy (clause type + section hash?)

---

## Prompt Design

### Source Material

Adapted from `evolsb/claude-legal-skill` (v3.0.0), which provides:
- CUAD 41 risk categories + extensions
- Contract-type checklists (NDA, SaaS, M&A, Payment, Finder/Broker)
- Market standard benchmarks with threshold tables
- Negotiability ratings (High/Medium/Low/None)
- Pre-signing alert checklist
- Jurisdiction-aware notes

### Prompt Architecture

**Single combined prompt** with adaptive thinking enabled.

```
API Configuration:
  model: claude-sonnet-4-6
  thinking: { type: "adaptive" }
  effort: "high"
  max_tokens: 32768

System Prompt:
  1. Role definition (contract analysis specialist)
  2. CUAD risk categories (full taxonomy)
  3. Contract-type checklist (conditional — only include detected type's checklist)
  4. Market standard benchmarks table
  5. Negotiability guide
  6. Output schema (JSON specification with examples)
  7. Self-check rules (verify completeness before outputting)

User Message:
  1. [Contract markdown with ¶ paragraph anchors — at TOP per Anthropic long-context best practice]
  2. Party context (who is "you" in this analysis)
  3. Specific instructions (at BOTTOM per Anthropic best practice)
```

### Key Prompt Adaptations from Legal Skill

| Skill Pattern | Our Adaptation |
|---|---|
| Markdown output | Structured JSON matching Zod schema |
| "Section 8.2" references | `anchorId: "¶13"` paragraph markers for exact position mapping |
| "Redline: change X → Y" | `currentLanguage` + `suggestedLanguage` + `fallbackLanguage` fields |
| "Ask which party you are" | Auto-injected from `callerParty` in ExtractionContext |
| All checklists included | Conditional inclusion — only relevant contract type's checklist |
| Severity: 🔴🟡🟢 emojis | `severity: "critical" | "notable" | "informational"` enum |
| Negotiability as prose | `negotiability: "high" | "medium" | "low" | "none"` enum |

### Self-Check Instruction

Appended to the prompt (per Anthropic best practice):

```
Before outputting your final JSON, verify:
1. Every substantive clause in the document has been assessed
   (either as a finding or in the acceptable list)
2. Every finding with severity "critical" or "notable" has both
   currentLanguage and suggestedLanguage (except missing clause findings)
3. Every anchorId references a real ¶ marker from the document
4. No duplicate findings for the same clause
5. Missing clause findings have an insertAfter anchorId
6. The executive summary accurately reflects the findings
```

---

## Paragraph Anchor System

### How It Works

During `extractForAi()`, each paragraph/heading gets a sequential marker:

```markdown
[¶1] ## 1. Definitions

[¶2] "Agreement" means this Master Services Agreement...

[¶3] "Confidential Information" means all information disclosed...

[¶4] ## 2. Services

[¶5] Vendor shall provide the Services described in Exhibit A...
```

A position map (`Map<string, TiptapNodePosition>`) is built as a side effect of extraction, mapping `¶1` → the exact Tiptap node that produced it.

The AI references these markers in its output:

```json
{
  "anchorId": "¶5",
  "currentLanguage": "Vendor shall provide the Services described in Exhibit A",
  "suggestedLanguage": "Vendor shall provide the Services described in Exhibit A in accordance with the service levels set forth in Exhibit B"
}
```

Apply looks up `¶5` → gets the Tiptap node → `indexOf("Vendor shall provide")` within that node → exact character position → create redline marks.

### Why This Works

- **Deterministic:** We build both sides of the mapping (extraction + lookup)
- **Reliable:** ~99% — only fails if AI hallucinates a ¶ ID (detectable, rejectable)
- **Cheap:** ~5-6 tokens per paragraph, negligible cost increase
- **Precise:** Sub-paragraph precision via `indexOf` within a single node (50-200 chars, not 50,000)

### v1.2: Hybrid On-Demand Suggestions

For complex cases (missing clauses, major rewrites) where inline suggestion quality isn't good enough, add a focused second API call when the user clicks "Show fix":

```
Input: just the relevant clause text (~200 tokens)
Output: precise before/after language (~200 tokens)
Latency: ~2 seconds
```

This is the "deferred suggestions" pattern — run analysis immediately, generate suggestions on-demand.

---

## Metrics

### North Star

**Apply rate:** % of critical/notable findings where the user clicks Apply. Target: >30% (users find the suggestions useful enough to act on).

### Quality Metrics

| Metric | Target |
|---|---|
| False negative rate (critical risks missed) | < 5% |
| Suggestion acceptance rate (applied without modification) | > 50% of applies |
| Anchor accuracy (¶ markers map to correct clause) | > 98% |
| Executive summary accuracy (matches findings) | > 90% (user thumbs up/down) |

### Adoption Metrics

| Metric | Target (3 months) |
|---|---|
| AI Review activation rate (% of contract opens) | > 40% |
| Return usage (use on 2nd+ contract) | > 60% |
| Average findings interacted with per session | > 3 |

---

## Feature Flag

**No feature flag.** AI Review is always available. Gating by pricing tier can be added later if needed, but the feature should be discoverable by all users from day one.

---

## Out of Scope (v1)

- Clause focus mode (v1.1)
- Hybrid on-demand suggestions for complex cases (v1.2)
- Suggestion outcome tracking / memory engine integration (Phase 7c)
- Obligation extraction (future, separate UI)
- Contradiction detection (future)
- Plain English translation (future, on-demand per clause)
- Template comparison / semantic diff (Phase 7b)
- Streaming / SSE delivery (future optimization)
- Margin dots / inline signals (future)
- Left panel / three-column layout (future, if needed)
- Mobile UX (desktop only)

---

## Version Roadmap

| Version | Features | Dependencies |
|---|---|---|
| **v1.0** | Core 4 analysis, AI Review tab, finding cards, Apply flow, paragraph anchors, bidirectional nav | Phase 7a pipeline |
| **v1.1** | Clause focus mode (blur/focus), cross-tab card surfacing | v1.0 + clause-to-card mapping |
| **v1.2** | Hybrid on-demand suggestions, margin dot indicators | v1.1 |
| **v2.0** | Suggestion outcome tracking, memory engine integration | Phase 7c |
