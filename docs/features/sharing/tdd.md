# TDD — Controlled Sharing + External Access (Phase 5)

**Feature:** Phase 5 — Controlled Sharing + External Access
**Status:** Specced, not started
**Depends on:** Phase 2 (Comments), Phase 4 (Redlines)
**PRD:** `docs/features/sharing/prd.md`

---

## 1. Overview

Phase 5 adds the ability for internal users to share contracts with external counterparties via personalised email invitations. External users get scoped access (Viewer / Commenter / Reviewer) enforced at the API layer. Internal comments are never exposed to external users. Redlines follow the opposite-party accept/reject model.

This document covers:
- Schema changes
- API surface (new routes + changes to existing routes)
- Opposite-party enforcement logic
- Comment visibility enforcement
- Account model for guests (no org)
- Email notification system
- UI components
- Test plan

---

## 2. Schema Changes

### 2.1 Extend `external_links`

The existing `external_links` table handles generic link metadata. Phase 5 extends it to support expiry display, email-based revocation notifications, and the one-canonical-link model.

No structural changes needed — the existing columns (`token`, `permission`, `expires_at`, `revoked_at`) are sufficient. One migration is needed to add a `label` column for display in the Share dialog:

```sql
ALTER TABLE external_links ADD COLUMN label text; -- e.g. "Shared with Acme Corp"
```

### 2.2 New table: `contract_accesses`

Tracks which users have been explicitly invited to a contract, at what role, with what expiry.

```sql
contract_accesses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id     uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  user_id         text,                             -- null until the invitee creates/links their account
  email           text NOT NULL,                    -- the address the invite was sent to
  role            text NOT NULL
                  CHECK (role IN ('viewer', 'commenter', 'reviewer', 'editor')),
  is_external     boolean NOT NULL DEFAULT false,   -- true = counterparty, false = org member
  granted_by      text NOT NULL,                    -- user_id of the sharer (internal user)
  expires_at      timestamptz,                      -- null = no expiry
  revoked_at      timestamptz,                      -- set by internal user to remove access
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (contract_id, email)
)

CREATE INDEX contract_accesses_contract_idx ON contract_accesses (contract_id) WHERE revoked_at IS NULL;
CREATE INDEX contract_accesses_user_idx    ON contract_accesses (user_id)      WHERE revoked_at IS NULL;
```

**Design notes:**
- `user_id` is null until the invitee logs in or creates an account. When they authenticate, the magic link handler sets `user_id` on all `contract_accesses` rows where `email` matches.
- `email` is the source of truth for "who was invited". The `user_id` is a linked identity once they authenticate.
- `UNIQUE (contract_id, email)` prevents duplicate invites. Re-inviting the same address is a no-op (or role update).
- External users cannot have role `editor` — enforced at the API layer on write.

### 2.3 New table: `invite_tokens`

One-time magic links per invitee, for first-access login without friction.

```sql
invite_tokens (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  access_id       uuid NOT NULL REFERENCES contract_accesses(id) ON DELETE CASCADE,
  token           uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  used_at         timestamptz,                      -- null = unused
  expires_at      timestamptz NOT NULL,             -- 7 days from creation
  created_at      timestamptz NOT NULL DEFAULT now()
)

CREATE INDEX invite_tokens_token_idx ON invite_tokens (token) WHERE used_at IS NULL;
```

**Design notes:**
- Token is a UUID v4 — unguessable, used exactly once.
- Expired tokens (past `expires_at`) are rejected even if `used_at` is null. This prevents old links from being reused.
- After first use, `used_at` is set. Subsequent access uses the canonical share URL + normal session auth.
- Tokens are not rotated on re-invite — a new token is created and the old one is soft-invalidated via `used_at = now()`.

### 2.4 Extend `audit_logs`

Audit log actions are string constants. Add Phase 5 actions:

```
share.access_granted     -- user added to contract_accesses
share.access_revoked     -- revoked_at set on contract_accesses
share.link_opened        -- external user hit the contract page
share.magic_link_used    -- invite_token consumed
share.link_expired       -- request rejected because expires_at has passed
```

These are logged by the API handlers and are visible to the internal contract owner. External users never see the audit log.

### 2.5 No `withdrawn` status on redlines

The current `REDLINE_STATUSES = ["pending", "accepted", "rejected"]` enum is missing `withdrawn`. Add it:

```sql
-- In packages/types/src/index.ts:
export const REDLINE_STATUSES = ["pending", "accepted", "rejected", "withdrawn"] as const;
```

Also add to the Drizzle schema constraint for `redlines.status`. Run a migration to update the check constraint.

---

## 3. Role Model

The PRD defines four contract roles. Map them to capabilities:

| Role | Read | Comment (external) | Redline | Direct edit |
|---|---|---|---|---|
| `viewer` | ✅ | ❌ | ❌ | ❌ |
| `commenter` | ✅ | ✅ | ❌ | ❌ |
| `reviewer` | ✅ | ✅ | ✅ | ❌ |
| `editor` | ✅ | ✅ | ✅ | ✅ |

**Rules enforced at API layer:**
1. External users (`is_external = true`) cannot be granted `editor` role — return `400` if attempted.
2. A request from an external session is checked against `contract_accesses.role` on every write operation.
3. Expiry is checked on every request (`expires_at < now()` → `403`).
4. Revocation is checked on every request (`revoked_at IS NOT NULL` → `403`).

**`packages/types/src/index.ts` additions:**
```ts
export const CONTRACT_SHARE_ROLES = ["viewer", "commenter", "reviewer", "editor"] as const;
export type ContractShareRole = (typeof CONTRACT_SHARE_ROLES)[number];
```

---

## 4. API Routes

### 4.1 New routes

```
POST   /api/contracts/[contractId]/share/invite      Add invitees, send emails
GET    /api/contracts/[contractId]/share/access      List current access (internal only)
PATCH  /api/contracts/[contractId]/share/access/[accessId]   Update role or expiry
DELETE /api/contracts/[contractId]/share/access/[accessId]   Revoke access

GET    /api/share/invite/[token]    Resolve magic link → authenticate + redirect
```

### 4.2 Changed routes

The existing `POST /api/contracts/[contractId]/share` (generic link creation) is kept. The new `/share/invite` route handles per-person invites. These are independent: one creates a generic link token, the other creates `contract_accesses` rows.

### 4.3 Route specs

#### `POST /api/contracts/[contractId]/share/invite`

**Auth:** Internal session required. Caller must be org member.

**Request body:**
```ts
{
  invitees: Array<{
    email: string          // required
    role: ContractShareRole
    expiresAt?: string     // ISO 8601 datetime, omit for no expiry
  }>
}
```

**Processing:**
1. Validate each email with Zod (`z.string().email()`).
2. Reject any invitee with `role = 'editor'` who is not an org member (check `member` table). Return `400 { error: "external_editor_not_allowed", email }`.
3. For each invitee:
   a. Upsert into `contract_accesses` (insert or update role/expires_at if email already exists and is not revoked).
   b. Create a new `invite_tokens` row (expires 7 days from now). If the invitee already had an unused token, mark the old one used.
   c. Enqueue a `send-email` pg-boss job: template `share-invitation`, payload includes invite token.
4. Return `200 { invited: [{ email, role, accessId }] }`.

**Edge cases:**
- Re-inviting an already-active email: update role, generate new token, resend email.
- Inviting an existing org member with `editor`: allowed — they're internal.
- Inviting an existing Pact user (guest from another contract): create access row, send email.

#### `GET /api/contracts/[contractId]/share/access`

**Auth:** Internal session + org member. External users never see the access list.

**Response:**
```ts
{
  accesses: Array<{
    id: string
    email: string
    role: ContractShareRole
    isExternal: boolean
    expiresAt: string | null
    revokedAt: string | null
    userId: string | null          // null if invitee hasn't logged in yet
    displayName: string | null     // populated once user account exists
  }>
}
```

#### `PATCH /api/contracts/[contractId]/share/access/[accessId]`

**Auth:** Internal session + org member.

**Request body:**
```ts
{
  role?: ContractShareRole
  expiresAt?: string | null        // null clears expiry
}
```

Apply same external/editor guard on role changes.

#### `DELETE /api/contracts/[contractId]/share/access/[accessId]`

**Auth:** Internal session + org member.

Sets `revoked_at = now()` on the `contract_accesses` row. Does NOT delete the row (audit trail). Enqueues a `send-email` job for the `access-revoked` template.

#### `GET /api/share/invite/[token]`

**Auth:** Public route — no session required to hit it.

**Processing:**
1. Look up `invite_tokens` where `token = $token AND used_at IS NULL AND expires_at > now()`. If not found: return `410 Gone` page with "This invite link has expired. Ask the sender for a new one."
2. Look up the linked `contract_accesses` row. Check `revoked_at IS NULL`. If revoked: return `403` page.
3. If the user is already logged in (session cookie present):
   a. Link `contract_accesses.user_id` to session user if not already set.
   b. Mark token used (`used_at = now()`).
   c. Redirect to `/contracts/[contractId]`.
4. If not logged in:
   a. Store the token in a short-lived session cookie (`invite_pending_token`, 30 min TTL).
   b. Redirect to `/auth/signup?invite=true` (or `/auth/login` if they have an account).
   c. After auth completes, the auth callback reads `invite_pending_token`, links the access row, marks token used, redirects to contract.
5. Log `share.magic_link_used` to `audit_logs`.

### 4.4 Modifications to existing routes

#### `GET /api/contracts/[contractId]/comments`

Already filters by visibility for external sessions. Phase 5 changes how "external session" is identified:

**Before Phase 5:** External session = request carries a generic link token header.
**After Phase 5:** External session = user is logged in but `is_external = true` in their `contract_accesses` row for this contract.

The check logic in `resolveContractAccess()` must be extended to:
1. First check if the caller is an org member (existing behaviour).
2. If not an org member, check `contract_accesses` where `user_id = session.user.id AND contract_id = $id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`.
3. If found: attach `{ isExternal: true, role: access.role }` to the resolved context.
4. If not found: `403`.

The comments query then checks `context.isExternal` to decide the visibility filter.

#### `POST /api/contracts/[contractId]/comments`

For external sessions, force `visibility = 'external'` regardless of what the request body says. Internal users can choose visibility freely.

#### `GET /api/contracts/[contractId]/redlines`

External users can see all redlines (all parties' pending/resolved changes are visible to both sides). No filtering needed — redlines don't have a visibility field.

#### `PATCH /api/redlines/[redlineId]`

Opposite-party enforcement — see Section 5.

---

## 5. Opposite-Party Accept/Reject Logic

### 5.1 Party determination

A user's party for a given contract:
- **Internal:** caller's org matches `contracts.org_id` (i.e., the caller is an org member).
- **Counterparty:** caller has a `contract_accesses` row with `is_external = true`.

This is determined once per request in `resolveContractAccess()` and attached to the context object.

### 5.2 Enforcement rules

**On `PATCH /api/redlines/[redlineId]` with `{ status: "accepted" | "rejected" }`:**

```
1. Fetch the redline. Check the caller's party.
2. If redline.party === "internal" AND caller is internal → REJECT (403 "Cannot accept your own redline")
3. If redline.party === "counterparty" AND caller is external → REJECT (403 "Cannot accept your own redline")
4. If redline.party === "internal" AND caller is external → ALLOW
5. If redline.party === "counterparty" AND caller is internal → ALLOW
6. Special case — internal-only exception:
   - If NO external users have ever been added to this contract (contract_accesses has no is_external rows):
   - Any internal editor can accept/reject any internal redline.
   - Rationale: drafting phase, no counterparty exists yet.
7. Owner override: contract owner can always accept/reject. Check contract.created_by === session.user.id.
```

**On `PATCH /api/redlines/[redlineId]` with `{ status: "withdrawn" }`:**

```
1. Fetch the redline.
2. Internal caller + redline.party === "internal" → ALLOW (withdraw own redline)
3. External caller + redline.party === "counterparty" → ALLOW (withdraw own redline)
4. Any other combination → REJECT (403 "Can only withdraw your own redlines")
```

### 5.3 Type additions

```ts
// packages/types/src/index.ts
export const REDLINE_STATUSES = ["pending", "accepted", "rejected", "withdrawn"] as const;

export const ResolveRedlineSchema = z.object({
  status: z.enum(["accepted", "rejected", "withdrawn"]),
});
```

### 5.4 UI status language

The API response for redlines includes a computed `statusLabel` field:

```ts
type RedlineWithStatus = Redline & {
  statusLabel:
    | "Pending their review"    // caller proposed, waiting on other side
    | "Pending your review"     // other side proposed, caller's turn
    | "Accepted"
    | "Rejected"
    | "Withdrawn"
  availableActions: Array<"accept" | "reject" | "withdraw">
}
```

The API computes this based on `redline.party`, `redline.status`, and the caller's party. The UI renders the label directly — no permission logic in the frontend.

---

## 6. `resolveContractAccess()` Refactor

The existing helper in `apps/web/lib/contract-access.ts` handles internal org members only. Phase 5 extends it to return a richer context object:

```ts
type ContractAccessContext = {
  session: Session
  contract: Contract
  isExternal: boolean
  role: ContractShareRole | null  // null = org owner (full access)
  party: "internal" | "counterparty"
}
```

```ts
export async function resolveContractAccess(
  contractId: string
): Promise<{ context: ContractAccessContext } | { error: NextResponse }>
```

**Logic:**
1. Require session.
2. Fetch contract (404 if missing/deleted).
3. Check if caller is org member (`member` table). If yes → `{ isExternal: false, role: null, party: "internal" }`.
4. If not org member, check `contract_accesses` for `(contract_id, user_id, revoked_at IS NULL, not expired)`.
   - If found → `{ isExternal: true, role: access.role, party: "counterparty" }`.
   - If not found → `403`.
5. Return context.

All existing API routes that use `resolveContractAccess()` must be updated to destructure `{ context }` instead of `{ session, contract }`.

---

## 7. Guest Account Model

External users who click a magic link and don't have a Pact account are redirected to a streamlined signup flow:

### 7.1 Auth flow

1. `/api/share/invite/[token]` stores `invite_pending_token` cookie (30 min).
2. User lands on `/auth/signup?invite=true` — standard signup form (name + email + password or Google OAuth). Org creation step is **skipped**.
3. Better-Auth creates the user account without an org membership.
4. After auth, Better-Auth redirects to `BETTER_AUTH_URL + /auth/callback`.
5. The callback reads `invite_pending_token`, calls the invite resolution handler:
   a. Finds `invite_tokens` row.
   b. Sets `contract_accesses.user_id = newUserId` where email matches.
   c. Marks token used.
6. Redirect to `/contracts/[contractId]`.

### 7.2 Guest experience

- Guest users have a valid session but no org membership.
- The dashboard (`/dashboard`) for a guest shows only contracts they have explicit access to via `contract_accesses`. It shows an empty state banner: *"Ready to use Pact for your own contracts? Create your organisation."*
- API routes must handle guests: `GET /api/contracts/[contractId]` checks `contract_accesses` for guests who are not org members.

### 7.3 Org creation path

The "Create organisation" CTA on the guest dashboard routes to the existing org creation flow. Once an org is created, the user transitions from guest to org owner. Their existing `contract_accesses` rows remain intact.

---

## 8. Email Notifications

All emails are sent via Resend using React Email templates. Emails are dispatched as pg-boss jobs (job name: `send-email`) to keep API handlers fast.

### 8.1 Job payload

```ts
type SendEmailJob = {
  template:
    | "share-invitation"
    | "counterparty-commented"
    | "counterparty-redlined"
    | "redline-responded"
    | "access-revoked"
    | "link-expiring-soon"
  to: string          // recipient email
  data: Record<string, string>  // template variables
}
```

### 8.2 Email templates

| Template | Trigger | Recipient | Key variables |
|---|---|---|---|
| `share-invitation` | `POST /share/invite` | Counterparty | `sharerName`, `contractTitle`, `orgName`, `role`, `magicLink` |
| `counterparty-commented` | External user creates comment | Internal owner | `commenterName`, `contractTitle`, `commentBody`, `contractLink` |
| `counterparty-redlined` | External user creates redline | Internal owner | `commenterName`, `contractTitle`, `redlineText`, `contractLink` |
| `redline-responded` | Internal user accepts/rejects counterparty redline | Counterparty author | `responderOrgName`, `contractTitle`, `decision`, `redlineText`, `contractLink` |
| `access-revoked` | `DELETE /share/access/[id]` | Counterparty | `orgName`, `contractTitle` |
| `link-expiring-soon` | Cron job 24h before expires_at | Internal owner | `contractTitle`, `expiresAt`, `manageLink` |

### 8.3 Expiry notification cron

A pg-boss scheduled job runs every hour. It queries:
```sql
SELECT ca.*, c.title, c.created_by
FROM contract_accesses ca
JOIN contracts c ON c.id = ca.contract_id
WHERE ca.expires_at BETWEEN now() AND now() + interval '25 hours'
  AND ca.revoked_at IS NULL
  AND ca.user_id IS NOT NULL  -- only notify if they've actually accessed it
```

For each row, enqueue `send-email` with template `link-expiring-soon` to the internal owner. Deduplicate: track sent notifications in a metadata column or separate table to avoid re-sending.

### 8.4 Template files

```
apps/web/
  emails/
    share-invitation.tsx
    counterparty-commented.tsx
    counterparty-redlined.tsx
    redline-responded.tsx
    access-revoked.tsx
    link-expiring-soon.tsx
```

All templates extend a base layout (`emails/layout.tsx`) with Pact logo, footer, and brand colours.

---

## 9. Share Dialog UI

### 9.1 Component

`apps/web/components/editor/ShareDialog.tsx`

Opened via the "Share" button in the editor header (existing green pill). Replaces the current stub/no-op.

### 9.2 State

```ts
type Invitee = {
  email: string
  role: ContractShareRole
  isInternal: boolean       // detected via org member lookup
  status: "pending" | "added" | "error"
  errorMessage?: string
}

type ShareDialogState = {
  emailInput: string
  invitees: Invitee[]
  existingAccesses: ContractAccessRow[]   // loaded on open
  expiresAt: Date | null
  copyLinkLoading: boolean
  isSubmitting: boolean
}
```

### 9.3 UX flow

1. Dialog opens → fetch `GET /api/contracts/[contractId]/share/access` to populate existing access list.
2. User types an email into the input. On Enter or comma:
   a. Validate email format.
   b. Call `GET /api/orgs/[orgId]/members?email=...` to detect org membership.
   c. Label: org member → "Team member", default role `editor`; external → "External collaborator", default role `reviewer`.
   d. Add to `invitees` list.
3. Each invitee in the list shows email + role dropdown + remove (×) button.
4. Role dropdown: `viewer | commenter | reviewer | editor`. If `is_external`, `editor` option is disabled (greyed out with tooltip: "External collaborators cannot have Editor access").
5. Expiry date picker — optional. Leave blank = no expiry.
6. "Copy link" button copies the canonical share URL (`/contracts/[contractId]`). Does NOT use the invite token — the generic URL prompts auth and then access check.
7. "Done" button → `POST /api/contracts/[contractId]/share/invite` with the `invitees` array. On success, dialog closes and shows a toast: "Invites sent."
8. Existing access rows shown below the input with role shown on right, revoke (×) button.

### 9.4 One-time notice for external users

When an external user first lands on a contract page, show a dismissible banner:

> *"You're viewing as an external collaborator. Internal notes from the [Org] team are not visible to you."*

Dismissed state stored in `localStorage` keyed by `pact-external-notice-dismissed-${contractId}`. Never shown again once dismissed.

---

## 10. Mobile Read-Only View

Below 768px viewport width:
- The Tiptap editor is not rendered.
- A static HTML render of the contract content is shown, with redlines displayed as colour-coded inline markup (insertion = green underline, deletion = red strikethrough).
- A persistent banner: *"Open on a larger screen to comment or redline."*
- No commenting or redlining controls are rendered.

Implementation:
- `apps/web/app/(app)/contracts/[contractId]/page.tsx` detects viewport via a `useMediaQuery(768)` hook or a CSS-only approach using `hidden md:block`.
- The read-only renderer is a separate lightweight component that accepts `content: JSONContent` and renders it as HTML via `generateHTML()` from `@tiptap/html`.

---

## 11. Security Checklist

| Threat | Mitigation |
|---|---|
| External user reads internal comments | `resolveContractAccess()` sets `isExternal`. Comment query adds `AND visibility = 'external'` for external sessions. Never a UI toggle. |
| External user escalates to editor | API rejects `role = 'editor'` for any row with `is_external = true`. Enforced on create AND update. |
| External user accepts own redline | Opposite-party check in `PATCH /api/redlines/[redlineId]` compares `redline.party` to caller's party. |
| Invite token brute-force | Tokens are UUID v4 (122 bits entropy). Rate limit `/api/share/invite/[token]` to 10 req/min per IP via middleware. |
| Expired access still works | `expires_at` checked on every request in `resolveContractAccess()`, not just at creation. |
| Revoked user still in active session | `revoked_at` checked on every request. Active session is terminated on next API call. |
| Guest sees other org's contracts | `contract_accesses` scopes access per contract. No org-level query returns contracts the guest wasn't explicitly invited to. |
| Magic link reuse | `used_at IS NULL` required. Token is marked used atomically after first consumption. |

---

## 12. Test Plan

### 12.1 Unit tests

`apps/web/tests/unit/sharing.test.ts`

- `resolveContractAccess()` — returns internal context for org members
- `resolveContractAccess()` — returns external context for `contract_accesses` rows
- `resolveContractAccess()` — returns `403` for users with no access
- `resolveContractAccess()` — returns `403` for expired access
- `resolveContractAccess()` — returns `403` for revoked access
- Opposite-party logic: internal caller + internal redline → blocked
- Opposite-party logic: internal caller + counterparty redline → allowed
- Opposite-party logic: external caller + counterparty redline → blocked
- Opposite-party logic: external caller + internal redline → allowed
- Opposite-party logic: withdraw own redline → allowed
- Opposite-party logic: withdraw other party's redline → blocked
- Internal-only exception: no external users yet → internal can accept internal redline
- Owner override: contract owner can always accept

### 12.2 Integration tests

`apps/web/tests/integration/sharing.test.ts`

Setup: seed `org`, `users` (internal owner, external counterparty), `contract`, `contract_accesses` (reviewer), `redlines` (internal + counterparty pending).

- `POST /share/invite` — creates `contract_accesses` row, creates `invite_tokens` row, enqueues email job
- `POST /share/invite` — rejects `editor` role for external email
- `POST /share/invite` — re-inviting same email updates role, invalidates old token, creates new token
- `GET /share/access` — returns access list for internal user, returns `403` for external user
- `DELETE /share/access/[id]` — sets `revoked_at`, enqueues access-revoked email
- `GET /api/contracts/[contractId]/comments` — external session returns only `visibility = 'external'` comments
- `GET /api/contracts/[contractId]/comments` — internal count, IDs, bodies not returned to external session
- `POST /api/contracts/[contractId]/comments` — external session forces `visibility = 'external'` regardless of body
- `PATCH /api/redlines/[redlineId]` — counterparty accepts internal redline → status `accepted`
- `PATCH /api/redlines/[redlineId]` — internal user tries to accept own redline → `403`
- `PATCH /api/redlines/[redlineId]` — internal user accepts counterparty redline → status `accepted`
- `PATCH /api/redlines/[redlineId]` — `withdrawn` updates status and returns `200`
- `GET /api/share/invite/[token]` — valid unused token → sets `user_id`, marks used, redirects
- `GET /api/share/invite/[token]` — expired token → `410`
- `GET /api/share/invite/[token]` — already-used token → `410`
- `GET /api/share/invite/[token]` — revoked access → `403`

`apps/web/tests/integration/comments-visibility.test.ts` (extend existing)

- Internal comment never returned to external session (not even a count in response metadata)

### 12.3 E2E tests

`apps/web/tests/e2e/sharing.spec.ts`

- Internal user opens Share dialog, types external email, selects Reviewer role, clicks Done → success toast
- External user visits magic link → redirected to signup → completes signup → lands on contract with external-notice banner
- External-notice banner is dismissed and not shown on reload
- External user cannot see internal-visibility comments (verify in DOM / API response)
- External user proposes a redline, internal user sees "Pending your review" label and Accept/Reject buttons
- Internal user proposes a redline, internal user sees "Pending their review" label and Withdraw button only
- Internal user revokes access → external user's next API call returns 403
- Mobile viewport (375px): editor not rendered, read-only banner shown

---

## 13. Migrations Required

In order:

1. `ALTER TABLE external_links ADD COLUMN label text;`
2. Create `contract_accesses` table
3. Create `invite_tokens` table
4. Alter `redlines.status` check constraint to include `'withdrawn'`
5. Update `REDLINE_STATUSES` in `packages/types/src/index.ts`

Generate with:
```bash
pnpm db:generate  # after updating Drizzle schema files
pnpm db:migrate   # apply to DATABASE_URL
```

---

## 14. File Checklist

### New files

```
packages/db/src/schema/contract-accesses.ts   -- new Drizzle table
packages/db/src/schema/invite-tokens.ts        -- new Drizzle table

apps/web/app/api/contracts/[contractId]/share/
  invite/route.ts                              -- POST (create invites, send emails)
  access/route.ts                              -- GET (list access)
  access/[accessId]/route.ts                   -- PATCH (update role/expiry), DELETE (revoke)

apps/web/app/api/share/invite/[token]/route.ts  -- GET (resolve magic link)

apps/web/emails/
  layout.tsx
  share-invitation.tsx
  counterparty-commented.tsx
  counterparty-redlined.tsx
  redline-responded.tsx
  access-revoked.tsx
  link-expiring-soon.tsx

apps/web/components/editor/ShareDialog.tsx
apps/web/tests/unit/sharing.test.ts
apps/web/tests/integration/sharing.test.ts
apps/web/tests/e2e/sharing.spec.ts
```

### Modified files

```
packages/types/src/index.ts
  + CONTRACT_SHARE_ROLES, ContractShareRole
  + "withdrawn" to REDLINE_STATUSES
  + ResolveRedlineSchema updated to include "withdrawn"
  + InviteSchema (Zod)

packages/db/src/schema/index.ts
  + export contractAccesses, inviteTokens

apps/web/lib/contract-access.ts
  → extended to return ContractAccessContext (isExternal, role, party)

apps/web/app/api/contracts/[contractId]/comments/route.ts
  → external session filter + force external visibility on POST

apps/web/app/api/redlines/[redlineId]/route.ts
  → opposite-party enforcement + withdrawn status support

apps/web/components/editor/ContractEditor.tsx
  → wire ShareDialog, external-notice banner

apps/web/app/(app)/contracts/[contractId]/page.tsx
  → mobile read-only view
```

---

## 15. Open Questions (to resolve before build)

1. **Resend API key** — already in env var list but not used yet. Confirm the Resend account is set up and the free tier (3k emails/mo) is sufficient for launch volume.

2. **Better-Auth guest signup** — does the current Better-Auth config allow account creation without org creation? Verify the organizations plugin doesn't enforce org creation as a required signup step.

3. **Email template design** — React Email templates need to be designed and reviewed before implementation. Build them alongside the Share dialog to keep the visual language consistent.

4. **Rate limiting** — magic link route needs per-IP rate limiting. Confirm whether this is handled at the Vercel edge (middleware) or in the route handler.

5. **Hocuspocus external session** — Phase 3 (collab) is not yet built, so external users don't get WebSocket access in Phase 5. When Phase 3 ships, `onAuthenticate` in `apps/collab/src/auth.ts` must be extended to accept external session tokens and enforce read-only write guards for non-editor roles.
