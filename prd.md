# PRD — Pact: Single-Source Negotiation CLM with Institutional Memory

---

## 1. Core Product Thesis

One canonical contract document. Multiple controlled views. AI that remembers negotiation history and patterns.

You eliminate:
- Copy-paste chaos
- Internal comment leaks
- Email loops
- Version confusion
- Manual memory of "what did we accept last time?"

---

## 2. Problem Statement

### Current workflow pain (the exact workflow this replaces)
1. Upload contract to Google Docs
2. Leave internal comments
3. Manually remove internal comments before sending externally
4. Download a clean copy, send it
5. Counterparty redlines in their own copy
6. Re-upload, repeat

### Resulting issues
- Internal notes leak risk (one slip, they're exposed)
- Version forks (no single source of truth)
- No structured memory of negotiation decisions
- No institutional learning across contracts
- No unified view across legal, compliance, and ops
- AI cannot learn from discussion context because it's trapped in unstructured comments

---

## 3. Target Customer

**Primary:** In-house legal teams at growth-stage companies (Series A–C) with 1–5 person legal functions. Exact profile: companies contracting regularly with partners, vendors, and customers but unable to justify a full CLM like Ironclad or CobbleStone.

**Secondary:** SMBs and small teams (non-legal) with high contract volume — agencies, consultancies, SaaS companies managing customer agreements.

**Dogfood customer:** Builder works at a listed fintech. Product will be used internally from Phase 2 onwards to validate against real contracts and generate real negotiation data.

**Not targeting (v1):**
- Law firms (billing model conflicts with efficiency tools, longer sales cycle)
- Fortune 500 enterprise (procurement process, SOC 2 requirements, 9-month sales cycles)

---

## 4. Deployment Model

**Cloud-first SaaS.** Multi-tenant, hosted.

**Architecture constraint:** Designed for portability — Docker-first, no hard vendor lock-ins (no AWS-only managed services). On-prem is a future option that should not require a rewrite.

---

## 5. Product Pillars

### Pillar 1 — Single Canonical Document
- One document ID, no forks, no duplication
- Everything is layered on top of the same CRDT state:
  - Internal comment anchors
  - External comment anchors
  - Redline marks
  - Snapshot checkpoints
- The CRDT stores document content and anchor positions. All metadata (comment body, visibility, redline status) lives in the database.

### Pillar 2 — Multi-Visibility Commenting System
Comments support:
- **Visibility scope:** `internal` | `external` | `group` (e.g., Legal-only)
- **Role-based rendering:** external users see only external-scoped comments
- **Server-side enforcement:** external users cannot receive internal comment payloads — not even metadata counts
- **Export rules:** clean export strips all comments; filtered export respects visibility

This is not a UI toggle. It is a permission-aware comment model enforced at the API layer.

### Pillar 3 — Controlled Sharing Model
Instead of "download and send":
- Generate an external link
- Define access scope: `view` | `comment` | `redline`
- Visibility filter (hide internal comments) applied automatically
- Single doc ID maintained — no duplication ever
- Signed URLs with expiration

### Pillar 4 — Structured Redline + True Version Lineage
Track every redline:
- Change type: insert / delete / modify
- Author and party (internal / counterparty)
- Accept/reject decision + timestamp
- Who resolved it and when

Version snapshots are logical checkpoints, not file clones:
- Stored as ProseMirror JSON in the database
- Support: compare snapshot A vs B, compare internal vs external state, full diff view

### Pillar 5 — AI Clause Intelligence + Memory
**Clause analysis (per document):**
- Classify clause type automatically
- Highlight risk relative to internal playbook
- Suggest alternative language

**Negotiation Memory Engine (the moat):**
The system records for every resolved redline:
- Clause type
- Original and proposed text
- Internal discussion thread
- Final outcome (accepted / rejected / modified)
- Rationale (captured from comments)
- Participants

This builds an institutional negotiation dataset. Future contracts get:
- "In 7 prior fintech partner agreements, you rejected this indemnity language and replaced it with X."
- "Compliance flagged this clause 4 times."

The AI memory engine is the defensible moat. The editor is table stakes.

---

## 6. Contract Ingestion

**.docx upload is the primary ingestion path.** Users import existing contracts from Word.

Secondary: draft from scratch in the editor.

Not supported in v1: direct import from Google Docs, PDF ingestion, email parsing.

---

## 7. MVP Scope (Phase 0–2)

The minimum to go live and start dogfooding:

| Feature | Phase |
|---|---|
| Auth, orgs, memberships | Phase 0 |
| Contract list and metadata | Phase 0 |
| Tiptap editor + .docx import/export | Phase 1 |
| Internal comments with visibility scope | Phase 2 |
| Role-based comment rendering | Phase 2 |

**Not in MVP:**
- Real-time collaboration
- External sharing
- Redlines
- AI
- Snapshots
- PDF export

---

## 8. Full Phased Scope

| Phase | Features | Status |
|---|---|---|
| **0** | Foundation: monorepo, auth, org model, deploy pipeline, feature flags | ✅ Done |
| **1** | Core editor + .docx import/export, single-user editing | ✅ Done |
| **1.5** | DocxImporter (two-pass OOXML), rich formatting extensions, pagination fix | ✅ Done |
| **1.5** | Editor redesign: Google Docs-style chrome, toolbar, menus, inline title | ✅ Done |
| **2** | Internal comments: anchor model, visibility, threading — **dogfood begins** | ✅ Done |
| **4** | Redlines + unified annotations: track changes (custom marks), accept/reject, three editor modes, unified annotation cards (comments + redlines), bulk actions, redline threads. Worker deferred to Phase 7. | ✅ Done |
| **3** | Real-time collaboration: Hocuspocus, cursors, presence, WebSocket auth | Not started |
| **5** | Controlled sharing: external links, permission scopes, Resend email notifications. Note: access has no automatic expiry — manual revocation only. | In progress |
| **6** | Snapshots + compare, PDF export (Puppeteer), full-text contract search | Not started |
| **7** | AI pipeline: clause classification, NegotiationRecord extraction, pgvector embeddings | Not started |
| **8** | AI Memory UI: left panel with clause summary, risk flags, historical outcomes, suggestions | Not started |

**Phase 5 product note:** Share access does not expire automatically. `expires_at` is available as an optional manual field — the sharer can set a deadline if they want one. Access persists until the sharer explicitly revokes it via the Share dialog. This is a deliberate simplicity decision for Phase 5; automatic expiry reminders (cron job + email) are deferred to Phase 7 when `apps/worker` is deployed.

**Post Phase 8 (future):**
- Worker service (pg-boss) + NegotiationRecord extraction pipeline (deferred from Phase 4 to Phase 7 — resolution data stored in `redlines` table until then)
- Full obligations engine
- Automated playbook enforcement
- Cross-contract analytics dashboards
- Fine-tuned negotiation models
- On-prem deployment option
- **Imported comment author matching:** When a .docx is imported with comments, look through contract collaborators / org members to match the Word author name to a Pact user. If matched, link the comment to that user and indicate "likely match" in the UI.

---

## 9. Data Model (Canonical Reference)

### Comment
```
Comment {
  id
  contract_id
  anchor_mark_id        -- UUID stored as ProseMirror mark in the Yjs doc
  visibility_scope      -- internal | external | group_id
  author_id
  thread[]              -- array of replies (stored in comment_threads table)
  resolved_at
  created_at
}
```

### Redline
```
Redline {
  id
  contract_id
  mark_id               -- UUID stored as ProseMirror mark
  change_type           -- insert | delete | modify
  author_id
  party                 -- internal | counterparty
  status                -- pending | accepted | rejected
  original_text
  proposed_text
  resolved_by
  resolved_at
  created_at
}
```

### Negotiation Memory Record
```
NegotiationRecord {
  id
  org_id
  clause_type
  original_text_hash
  proposed_text_hash
  final_text
  decision              -- accepted | rejected | modified
  internal_discussion_summary
  participants[]
  contract_type
  contract_id
  created_at
}
```
Stored separately from the document. Created asynchronously after redline resolution.

---

## 10. AI Memory Architecture

### Contract Knowledge Graph
Entities: clause type, organization, risk category, negotiation outcome, counterparty type, compliance flags

Each resolved redline enriches this graph via the NegotiationRecord pipeline.

### AI Retrieval Stack
- Vector search (pgvector): semantic clause similarity
- Structured filters: `clause_type = indemnity`, `contract_type = partnership`
- Historical outcome weighting

### Suggestion Engine Flow
```
Input: clause text
→ classify clause type (Claude API)
→ retrieve semantically similar historical clauses (pgvector)
→ retrieve outcomes + discussion summaries
→ generate preferred language suggestion (Claude API)
→ return: suggested text + traceability to stored records (no hallucination)
```

---

## 11. UX Model

### Editor View (when reviewing a contract)
**Left panel:**
- Clause summary (AI-generated)
- Risk flags
- "In prior contracts" — historical negotiation outcomes for similar clauses
- Internal discussion summary for this clause

**Inline editor:**
- Redlines (tracked changes, color-coded)
- Internal comment bubbles (blue)
- External comment bubbles (yellow)
- Comment groups (e.g., Legal-only, shown in distinct color)

### Export
- Clean version (no comments, no redlines)
- With redlines
- With comments (filtered by visibility scope)
- PDF or .docx

No duplication. No download-to-edit loops.
