# PRD — Controlled Sharing

**Feature:** Phase 5 — Controlled Sharing + External Access
**Status:** Specced, not started
**Depends on:** Phase 2 (Comments), Phase 4 (Redlines)

---

## Problem

Today, sharing a contract for external review means:
1. Manually stripping internal comments before sending
2. Emailing a Word attachment
3. Receiving a different file back with their changes
4. No structured record of who saw what, when, or why decisions were made

Pact's sharing model eliminates all of this. One document. Controlled visibility. Full audit trail. Both parties work on the same contract — they just see different layers of it.

---

## Users

Two distinct users for this feature:

**The sharer (internal user)**
An in-house lawyer or contract owner who wants to send a contract to a counterparty for review. They need confidence that internal notes won't leak, that the counterparty's changes are tracked, and that they remain in control.

**The recipient (counterparty)**
A lawyer or business person at the counterparty organisation. They have never used Pact. They received a link via email. Their priority is: read the contract, mark up their changes, respond — with minimal friction. They should not need to understand the product to use it.

---

## Core UX Journey

### Sharer's journey

1. Opens the Share dialog from the editor header ("Share" button, top right)
2. Types or pastes one or more email addresses into the input field
3. As each valid email is entered, the backend auto-detects:
   - Email matches an org member → labelled **"Team member"**, defaults to **Editor**
   - Email is outside the org → labelled **"External collaborator"**, defaults to **Reviewer**
4. User can adjust the role per person if needed (see Roles section)
5. Emails accumulate in a list below the input with role shown on the right and a remove (×) button
6. A single shareable link is shown at the bottom — "Copy link"
7. Clicking **Done** sends each new invitee an email with their personalised access link
8. Anyone already on the list who was previously invited is not re-emailed

**The share dialog also shows:**
- Current people with access (name, email, role)
- Contract owner listed as "Owner" (cannot be changed in this dialog)
- An expiry date picker (optional — leave blank for no expiry)

### Counterparty's journey

1. Receives an email: *"[Name] shared [Contract Title] with you on Pact"*
2. Clicks the link → lands on the contract
3. If not logged in → prompted to create a lightweight account (name + email + Google or password). This takes under 30 seconds. No org creation required.
4. After auth, sees the contract with a one-time notice: *"You're viewing as an external collaborator. Internal notes from the [Org] team are not visible to you."* Dismissed, never shown again.
5. Can read, comment, or redline — depending on their assigned role
6. Their changes are automatically attributed to them
7. Gets an email notification when the internal team responds to their redline or comment

---

## Roles

Four roles, available to all users. **Editor is blocked for external users** — the API enforces this regardless of what the UI allows.

| Role | Read | Comment | Redline | Direct edit |
|---|---|---|---|---|
| **Viewer** | ✅ | ❌ | ❌ | ❌ |
| **Commenter** | ✅ | ✅ | ❌ | ❌ |
| **Reviewer** | ✅ | ✅ | ✅ | ❌ |
| **Editor** | ✅ | ✅ | ✅ | ✅ |

**Default role assignment:**
- Org member detected → Editor
- External email detected → Reviewer

Both defaults can be manually overridden before sending.

**Why Commenter exists separately from Reviewer:**
A counterparty business stakeholder may need to flag concerns ("this term seems aggressive") without having the authority to propose formal redlines. Their legal team handles the actual redlining. Commenter gives them a voice without formal negotiating power.

---

## Comment Visibility

External users see only comments marked `visibility = 'external'` (amber). Internal comments (`visibility = 'internal'`, blue) are never returned to external sessions — not even a count is exposed.

This is not a UI toggle. It is enforced at the SQL layer on every API call. An external session cannot retrieve internal comment content regardless of how the request is constructed.

Internal users who share a contract should mark comments they want the counterparty to see as `external` before or during the review period. All other comments remain invisible to the outside.

---

## The Opposite-Party Accept/Reject Model

Redlines can only be accepted or rejected by the party that did **not** propose them. This eliminates self-dealing and enforces genuine negotiation.

**The three actions, clearly separated:**

| Action | Who can do it | When |
|---|---|---|
| **Accept / Reject** | The party that did not propose the redline | Responding to the other side's change |
| **Withdraw** | The party that proposed the redline | Pulling back their own change |
| **Override accept** | Contract owner only | Admin escape hatch for deadlocks |

**Party is defined at the org level, not the individual level.** All internal users are one party. All external users on a given contract are the other party. This means:
- If Alice (internal) proposes a redline, any external Reviewer can accept it
- If the counterparty proposes a redline, any internal Editor can accept it
- If Alice (internal) proposes a redline, Bob (internal) cannot accept it — only the external party can

**Internal-only exception:**
If a contract has no external users yet (drafting internally in suggesting mode), any internal Editor can accept/reject any internal redline. The opposite-party rule only activates once an external collaborator is added.

---

## What the User Sees (Not the Rule)

The complexity above is never shown to users. They see only the available action for their context:

**Internal user, counterparty proposed the redline:**
```
✎  "liability shall not exceed..."
   Jane Smith · Acme Corp

[✓ Accept]  [✗ Reject]
```

**Internal user, they proposed the redline:**
```
✎  "liability shall not exceed..."
   You · Pending their review

[Withdraw]
```

**Counterparty, they proposed the redline:**
```
✎  "liability shall not exceed..."
   You · Pending review

[Withdraw]
```

**Status language replaces permission explanations:**

| Status shown | Meaning |
|---|---|
| "Pending their review" | You proposed, waiting on them |
| "Pending your review" | They proposed, your turn |
| "Accepted" | Resolved |
| "Rejected" | Resolved |
| "Withdrawn" | Pulled back |
| "Conflict — needs resolution" | Two redlines overlap the same text |

---

## Asymmetric Power Dynamic

The internal user retains structural control. The counterparty gets transparency. Both are comfortable.

**Internal user controls:**
- Who has access and at what role
- Expiry: when access automatically ends
- Revocation: remove access at any time, effective immediately
- Accept/reject of all counterparty-proposed redlines
- Internal notes that the counterparty never sees

**Counterparty gets:**
- Full visibility into their own proposed changes and their status
- Email notification when the internal team responds
- Confidence that their changes are recorded and cannot silently disappear
- The same read-only snapshot of the contract text (no hidden version)

The counterparty doesn't need control. They need to trust the process. Explicit statuses, attribution, and notifications provide that trust without giving them power they shouldn't have.

---

## Account Model for External Users

External users who receive a share link are not part of any Pact org.

**Account vs org are separate things:**
- **Account** — email identity, can log in to Pact
- **Org** — a company workspace with contracts and team members
- **Guest** — has an account, can access contracts shared with them, no org membership

When a counterparty creates an account to access a shared contract:
- They can see and interact with any contracts explicitly shared with them
- They cannot see each other's contracts or the sharer's org
- They cannot create contracts or access the dashboard (nothing to show without an org)
- If they want to use Pact for their own company, they can create an org at any point

**The viral loop:**
The guest experience is the product demo. A counterparty who reviews a contract on Pact, marks it up, and sees their redlines tracked has experienced the core product. The path from guest → org creator is: a banner in their empty dashboard — *"Ready to use Pact for your own contracts? Create your organisation."*

---

## Audit Trail

Every access event for a shared contract is logged:

- Link opened (user, timestamp, IP)
- Comment added (user, visibility, timestamp)
- Redline proposed (user, clause, timestamp)
- Redline accepted / rejected / withdrawn (user, timestamp)
- Access revoked (by whom, timestamp)
- Link expired (timestamp)

This log is viewable by the internal contract owner. The counterparty does not see the audit log.

---

## Link Model

**One canonical share URL per contract.** The URL is not secret — it is the entry point. Access is gated by authentication and the `contract_accesses` table, not by URL secrecy.

When a user opens the share URL:
- If they are logged in and on the access list → enter the contract at their permission level
- If they are logged in but not on the access list → "You don't have access to this contract. Request access." (sends notification to contract owner)
- If they are not logged in → prompted to log in or create an account, then access is checked

**Invitees receive a personalised magic link in their email.** This link is unique to them, expires after first use, and logs them directly in. Subsequent visits use the canonical URL + login. The magic link is a convenience for first access only.

**Expiry and revocation:**
- Expiry is enforced server-side on every request, not just at creation
- Revoked access is checked on every request
- Revocation takes effect immediately — an active session is terminated on the next API call

---

## Email Notifications

All emails sent via Resend with React Email templates.

| Trigger | Recipient | Subject |
|---|---|---|
| Share invitation | Counterparty | "[Name] shared [Contract] with you" |
| Counterparty commented | Internal owner | "[Name] commented on [Contract]" |
| Counterparty redlined | Internal owner | "[Name] proposed a change to [Contract]" |
| Internal redline responded to | Counterparty | "Your proposed change was [accepted/rejected]" |
| Access revoked | Counterparty | "Your access to [Contract] has been removed" |
| Link expiring in 24h | Internal owner | "Share link for [Contract] expires tomorrow" |

---

## Mobile

Counterparties frequently open links on their phone. The contract renders as read-only formatted HTML on viewports below 768px — no Tiptap editor. Redlines are shown as static colour-coded markup. A persistent banner: *"Open on a larger screen to comment or redline."*

Mobile view: read-only for all roles. No editing, commenting, or redlining on mobile in v1.

---

## Out of Scope (v1)

- Group visibility (`visibility = 'group'`) — schema ready, UI deferred
- Real-time presence for external users (counterparty cursors) — Phase 3
- PDF export of the clean version — Phase 6
- Counterparty org-to-org linking (both sides using Pact) — future
- "Request access" flow — can ship as a follow-up after core sharing works
- Clause locking (non-negotiable marks) — strong candidate for v2 of this feature
