# Phase 5 — Controlled Sharing: Implementation Plan

**Status:** Approved, ready to build
**Based on:** `docs/features/sharing/prd.md` + `docs/features/sharing/tdd.md`
**Review session:** 2026-03-06

---

## Key Design Decisions (from review session)

| # | Decision | Choice |
|---|---|---|
| 1 | `resolveContractAccess()` refactor | **1A** — Change return type to `ContractAccessContext`, update all call sites at once |
| 2 | `external_links` vs `contract_accesses` | **2A** — Retire anonymous token access for Phase 5; auth + `contract_accesses` is the only path |
| 3 | Party model | **3B** — Sharer explicitly assigns party at invite time; auto-detected from org membership but overridable |
| 4 | `party` field on redlines | **4A** — Remove from `CreateRedlineSchema`; derive server-side from `ContractAccessContext.party` |
| 5 | Opposite-party enforcement | **5A** — Pure `enforceOppositeParty()` helper in `lib/` |
| 6 | Guest auth flow | **6C** — Lazy invite linking; onboarding gate checks for `invite_pending_token` cookie; guest dashboard with "Create org" CTA |
| 7 | Magic link rate limiting | **7A** — Next.js middleware, in-memory counter, `/api/share/invite/*` |
| 8 | `statusLabel` + `availableActions` | **8A** — Computed in the API, returned in the redline response |
| 9 | Email dispatch | **9C** — Fire-and-forget `void sendEmail().catch(log.error)` — **BACKLOG (Phase 7): migrate to pg-boss job queue** |
| 10 | Email templates | **10B** — All 6 templates |
| 11 | Expiry model | **Product change** — No automatic expiry. `expires_at` is an optional manual field (sharer sets if they want a deadline). No cron job in Phase 5. |
| 13 | ShareDialog UI | **13B** — Two sections: "Your team" + "Counterparty" |
| 14 | Guest dashboard | **14A** — Contracts list via `contract_accesses` + "Create org" CTA |
| 15 | Mobile read-only | **15A** — `useMediaQuery` + `generateHTML()` in client component |
| 16 | Test DB | **16A** — Real test database (`DATABASE_URL_TEST`) |
| 17 | Test scope | **17A** — Full test plan: all 30+ tests |
| 18 | E2E magic link | **18A** — Stub email; create `invite_tokens` row directly in test setup |

---

## Implementation Order

Steps must be followed in order — later steps depend on earlier ones.

---

### Step 1 — Type system (`packages/types/src/index.ts`)

**Why first:** Every other file imports from here.

Changes:
- Add `CONTRACT_SHARE_ROLES = ["viewer", "commenter", "reviewer", "editor"]` and `ContractShareRole` type
- Add `"withdrawn"` to `REDLINE_STATUSES`
- Update `ResolveRedlineSchema` to include `"withdrawn"` status
- **Remove `party` from `CreateRedlineSchema`** — derived server-side going forward
- Add `InviteSchema`:
  ```ts
  z.object({
    invitees: z.array(z.object({
      email: z.string().email(),
      role: z.enum(CONTRACT_SHARE_ROLES),
      isExternal: z.boolean(),         // sharer explicitly sets this
      expiresAt: z.string().datetime().optional(),
    }))
  })
  ```
- Add `ContractAccessContext` type:
  ```ts
  type ContractAccessContext = {
    session: Session
    contract: Contract
    isExternal: boolean
    role: ContractShareRole | null   // null = org owner (full access)
    party: "internal" | "counterparty"
  }
  ```

---

### Step 2 — Schema: new tables (`packages/db/src/schema/`)

**New file: `contract-accesses.ts`**

```
contract_accesses (
  id              uuid PK
  contract_id     uuid FK contracts.id CASCADE
  user_id         text                     -- null until invitee authenticates
  email           text NOT NULL
  role            text NOT NULL CHECK (role IN ('viewer','commenter','reviewer','editor'))
  is_external     boolean NOT NULL DEFAULT false
  granted_by      text NOT NULL            -- user_id of sharer
  expires_at      timestamptz              -- null = no expiry (manual-only)
  revoked_at      timestamptz              -- set by sharer to remove access
  created_at      timestamptz NOT NULL DEFAULT now()
  UNIQUE (contract_id, email)
)

INDEX contract_accesses_contract_idx ON (contract_id) WHERE revoked_at IS NULL
INDEX contract_accesses_user_idx     ON (user_id)      WHERE revoked_at IS NULL
```

**New file: `invite-tokens.ts`**

```
invite_tokens (
  id          uuid PK
  access_id   uuid FK contract_accesses.id CASCADE
  token       uuid NOT NULL UNIQUE DEFAULT gen_random_uuid()
  used_at     timestamptz              -- null = unused
  expires_at  timestamptz NOT NULL     -- 7 days from creation
  created_at  timestamptz NOT NULL DEFAULT now()
)

INDEX invite_tokens_token_idx ON (token) WHERE used_at IS NULL
```

**Extend `external_links`** (`sharing.ts`):
- Add `label text` column — display name for the link (e.g., "Shared with Acme Corp")
- No functional changes — anonymous token access is retired for Phase 5

**Extend `redlines`** (`redlines.ts`):
- Update `status` type to include `"withdrawn"` (add to `.$type<RedlineStatus>()`)
- Run `pnpm db:generate` after both schema files are written

**Update `packages/db/src/schema/index.ts`**:
- Add `export * from "./contract-accesses"`
- Add `export * from "./invite-tokens"`

**Run migrations:**
```bash
pnpm db:generate
pnpm db:migrate
```

---

### Step 3 — `resolveContractAccess()` refactor (`apps/web/lib/contract-access.ts`)

Replace the current implementation entirely. New return type: `{ context: ContractAccessContext } | { error: NextResponse }`.

**Logic:**
1. Require session → 401 if missing
2. Fetch contract (404 if missing/deleted)
3. Check org membership (`member` table):
   - If found → `{ isExternal: false, role: null, party: "internal" }`
4. If NOT an org member, check `contract_accesses`:
   - `user_id = session.user.id AND contract_id = $id AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())`
   - If found → `{ isExternal: true, role: access.role, party: "counterparty" }`
   - If not found → 403

Return: `{ context: { session, contract, isExternal, role, party } }`

**Update all existing call sites** to destructure `context` instead of `{ session, contract }`:
- `apps/web/app/api/contracts/[contractId]/route.ts` (GET, PATCH, DELETE)
- `apps/web/app/api/contracts/[contractId]/comments/route.ts` (GET, POST)
- `apps/web/app/api/contracts/[contractId]/redlines/route.ts` (GET, POST)
- `apps/web/app/api/contracts/[contractId]/export/route.ts`
- `apps/web/app/api/contracts/[contractId]/import/route.ts`

---

### Step 4 — `enforceOppositeParty()` helper (`apps/web/lib/enforce-opposite-party.ts`)

Pure function — no DB calls, no side effects.

```ts
type EnforceResult = { allowed: true } | { allowed: false; reason: string }

export function enforceOppositeParty(params: {
  redlineParty: RedlineParty
  callerParty: "internal" | "counterparty"
  isContractOwner: boolean
  hasExternalUsers: boolean   // true if any contract_accesses row with is_external exists
  action: "accept" | "reject" | "withdraw"
}): EnforceResult
```

**Cases for accept/reject:**
1. Owner override: `isContractOwner` → always allowed
2. Internal-only exception: `!hasExternalUsers` + `callerParty === "internal"` → allowed (drafting phase)
3. `redlineParty === "internal" && callerParty === "internal"` → blocked ("Cannot accept your own redline")
4. `redlineParty === "counterparty" && callerParty === "counterparty"` → blocked
5. `redlineParty === "internal" && callerParty === "counterparty"` → allowed
6. `redlineParty === "counterparty" && callerParty === "internal"` → allowed

**Cases for withdraw:**
1. `callerParty === "internal" && redlineParty === "internal"` → allowed
2. `callerParty === "counterparty" && redlineParty === "counterparty"` → allowed
3. Any other combination → blocked ("Can only withdraw your own redlines")

---

### Step 5 — Update `PATCH /api/redlines/[redlineId]`

- **Remove** local `resolveRedlineAccess()` helper — replace with `resolveContractAccess(redline.contractId)`
- **Add** `withdrawn` to status handling (no audit action needed; just update status)
- **Add** `enforceOppositeParty()` check before accept/reject/withdraw
- **Add** DB query: `SELECT COUNT(*) FROM contract_accesses WHERE contract_id = $id AND is_external = true` to determine `hasExternalUsers`
- Keep existing audit log for accept/reject; add `REDLINE_WITHDRAWN` log event

---

### Step 6 — Update `GET /api/contracts/[contractId]/redlines`

- After `resolveContractAccess()`, compute `statusLabel` + `availableActions` per redline:
  ```ts
  function computeRedlineStatus(redline, callerParty, isContractOwner, hasExternalUsers): {
    statusLabel: string
    availableActions: ("accept" | "reject" | "withdraw")[]
  }
  ```
  This reuses the same party logic from `enforceOppositeParty()`.

- Return `statusLabel` and `availableActions` on every redline object in the response.

---

### Step 7 — Update `POST /api/contracts/[contractId]/redlines`

- **Remove** `party` from the validated request body
- **Derive** `party` from `context.party` (server-side)
- Reject redline creation for `role = "viewer"` sessions (403)

---

### Step 8 — Update `GET/POST /api/contracts/[contractId]/comments`

**GET:**
- After `resolveContractAccess()`, if `context.isExternal`:
  - Add `AND visibility = 'external'` to the query
  - Never return internal comment count, IDs, or bodies

**POST:**
- If `context.isExternal`: force `visibility = "external"` regardless of request body
- Reject comment creation for `role = "viewer"` sessions (403)

---

### Step 9 — New API routes

#### `POST /api/contracts/[contractId]/share/invite/route.ts`

Auth: internal session + org member only (403 for external).

Processing:
1. Validate body with `InviteSchema`
2. Reject `role = "editor"` for `isExternal = true` invitees
3. For each invitee:
   a. Upsert `contract_accesses` (insert or update role on conflict)
   b. If existing unused token: mark `used_at = now()`
   c. Insert new `invite_tokens` row (expires 7 days)
   d. `void sendInviteEmail(invitee, token, contract).catch(log.error)` — **BACKLOG (Phase 7): move to pg-boss**
4. Log `share.access_granted` audit events
5. Return `{ invited: [{ email, role, accessId }] }`

#### `GET /api/contracts/[contractId]/share/access/route.ts`

Auth: internal session + org member only.

Returns the full `contract_accesses` list for this contract (including revoked rows for audit display).

#### `PATCH /api/contracts/[contractId]/share/access/[accessId]/route.ts`

Auth: internal session + org member only.

Body: `{ role?: ContractShareRole, expiresAt?: string | null }`

- Apply same external/editor guard on role changes
- `null` expiresAt clears the expiry

#### `DELETE /api/contracts/[contractId]/share/access/[accessId]/route.ts`

Auth: internal session + org member only.

- Sets `revoked_at = now()` (soft delete — row kept for audit)
- `void sendAccessRevokedEmail(...).catch(log.error)` — **BACKLOG (Phase 7): move to pg-boss**
- Log `share.access_revoked` audit event

#### `GET /api/share/invite/[token]/route.ts`

Public route (no auth required to hit).

Processing:
1. Look up `invite_tokens WHERE token = $token AND used_at IS NULL AND expires_at > now()` → 410 if not found
2. Look up `contract_accesses` via `access_id` → 403 if `revoked_at IS NOT NULL`
3. If user is already logged in:
   - Link `contract_accesses.user_id` if not already set
   - Mark token `used_at = now()`
   - Log `share.magic_link_used`
   - Redirect to `/contracts/[contractId]`
4. If not logged in:
   - Store token in `invite_pending_token` cookie (30 min TTL, httpOnly, sameSite=lax)
   - Redirect to `/login?redirect=/contracts/[contractId]`
5. Log `share.link_opened`

---

### Step 10 — Rate limiting middleware (`apps/web/middleware.ts`)

Extend the existing middleware to rate-limit `GET /api/share/invite/*`:

```ts
// In-memory rate limiter — 10 requests per minute per IP
// BACKLOG: Replace with Redis-backed limiter for multi-instance deployments
const rateLimitMap = new Map<string, { count: number; resetAt: number }>()

function checkRateLimit(ip: string): boolean { ... }
```

Add `/api/share/invite` to the PUBLIC_PREFIXES list (route is public, but rate-limited).

---

### Step 11 — Email infrastructure

**`apps/web/lib/email.ts`**

```ts
// BACKLOG (Phase 7): This module sends emails synchronously via Resend.
// When apps/worker is deployed, replace with pg-boss job dispatch:
//   await boss.send('send-email', { template, to, data })
// The SendEmailJob type is defined in packages/types for the worker to consume.

import { Resend } from 'resend'

const resend = new Resend(process.env.RESEND_API_KEY)

export async function sendEmail(params: {
  template: EmailTemplate
  to: string
  data: Record<string, string>
}): Promise<void> { ... }
```

**`apps/web/emails/layout.tsx`** — base layout (Pact logo, footer, brand colours)

**Six templates** (all extend layout.tsx):
1. `share-invitation.tsx` — `sharerName`, `contractTitle`, `orgName`, `role`, `magicLink`
2. `counterparty-commented.tsx` — `commenterName`, `contractTitle`, `commentBody`, `contractLink`
3. `counterparty-redlined.tsx` — `commenterName`, `contractTitle`, `redlineText`, `contractLink`
4. `redline-responded.tsx` — `responderOrgName`, `contractTitle`, `decision`, `redlineText`, `contractLink`
5. `access-revoked.tsx` — `orgName`, `contractTitle`
6. `link-expiring-soon.tsx` — `contractTitle`, `expiresAt`, `manageLink` *(only sent when sharer set an explicit expiry)*

---

### Step 12 — Auth flow: onboarding gate bypass

**`apps/web/app/(auth)/onboarding/page.tsx`**

Add: before rendering the `OnboardingForm`, check for `invite_pending_token` cookie:
```ts
const pendingToken = cookies().get('invite_pending_token')?.value
if (pendingToken) {
  // Resolve the invite: link contract_accesses.user_id, mark token used
  const contractId = await resolveInviteToken(session.user.id, pendingToken)
  if (contractId) {
    cookies().delete('invite_pending_token')
    redirect(`/contracts/${contractId}`)
  }
}
```

**`apps/web/lib/resolve-invite-token.ts`** — shared helper:
1. Find `invite_tokens` where `token = $token AND used_at IS NULL AND expires_at > now()`
2. Find linked `contract_accesses` where `email = session.user.email`
3. Set `contract_accesses.user_id = session.user.id`
4. Set `invite_tokens.used_at = now()`
5. Log `share.magic_link_used`
6. Return `contractId`

---

### Step 13 — Guest dashboard (`apps/web/app/(app)/dashboard/`)

Modify the dashboard page/data fetch:

1. Detect guest: `!session.session.activeOrganizationId`
2. If guest:
   - Fetch contracts via `SELECT * FROM contracts c JOIN contract_accesses ca ON ca.contract_id = c.id WHERE ca.user_id = $userId AND ca.revoked_at IS NULL`
   - Show "Create your organisation" banner/card at top of the page
   - "Create org" button routes to `/onboarding` (the standard org creation flow)
3. If org member: existing org-scoped contract list (unchanged)

---

### Step 14 — ShareDialog UI (`apps/web/components/editor/ShareDialog.tsx`)

**State shape:**
```ts
type ShareDialogState = {
  teamEmailInput: string
  counterpartyEmailInput: string
  teamInvitees: Invitee[]
  counterpartyInvitees: Invitee[]
  existingAccesses: ContractAccessRow[]
  isSubmitting: boolean
}
```

**Layout (two-section, per decision 13B):**
```
── Your team ─────────────────────────────
  [email input + Enter to add]
  jane@acme.com   [Editor ▾]   [×]

── Counterparty ──────────────────────────
  [email input + Enter to add]
  bob@corp.com    [Reviewer ▾]  [×]
  (Editor option greyed out with tooltip)

[optional expiry date picker]
[Copy link]   [Done]
```

**Behaviour:**
- On email enter: auto-detect org membership via `GET /api/orgs/[orgId]/members?email=...`
  - Org member in "Your team" section → default role `editor`
  - External email in "Your team" section → default role `editor`, but flag as unusual
  - Any email in "Counterparty" section → `is_external = true`, default role `reviewer`
- `editor` role disabled (greyed + tooltip) for counterparty invitees
- "Copy link" copies canonical `/contracts/[contractId]` URL (not a token)
- "Done" → `POST /api/contracts/[contractId]/share/invite`
- On open → `GET /api/contracts/[contractId]/share/access` populates existing access list

---

### Step 15 — External-notice banner (`apps/web/components/editor/ContractEditor.tsx`)

When `isExternal` is true (determined from the contract page data fetch):

```tsx
{isExternal && !isDismissed && (
  <ExternalNoticeBanner
    orgName={contract.orgName}
    onDismiss={() => {
      localStorage.setItem(`pact-external-notice-dismissed-${contractId}`, "1")
      setIsDismissed(true)
    }}
  />
)}
```

Banner text: *"You're viewing as an external collaborator. Internal notes from the [Org] team are not visible to you."*

---

### Step 16 — Mobile read-only view (`apps/web/app/(app)/contracts/[contractId]/page.tsx`)

```tsx
const isMobile = useMediaQuery("(max-width: 767px)")

if (isMobile) {
  return <ContractReadOnly content={contract.content} />
}
```

**`apps/web/components/editor/ContractReadOnly.tsx`**:
- Uses `generateHTML(content, extensions)` from `@tiptap/html`
- Passes all custom extensions (InsertionMark, DeletionMark, CommentMark) so marks render correctly
- Persistent banner: *"Open on a larger screen to comment or redline."*
- No action buttons rendered

---

### Step 17 — Audit log constants

Add to `@pact/logger` LOG_EVENTS:
```ts
SHARE_ACCESS_GRANTED = "share.access_granted"
SHARE_ACCESS_REVOKED = "share.access_revoked"
SHARE_LINK_OPENED    = "share.link_opened"
SHARE_MAGIC_LINK_USED = "share.magic_link_used"
REDLINE_WITHDRAWN    = "redline.withdrawn"
```

---

### Step 18 — Tests

#### Unit tests (`apps/web/tests/unit/sharing.test.ts`)

All 13 cases from TDD Section 12.1:
- `resolveContractAccess()` — 5 cases (org member, external user, no access, expired, revoked)
- `enforceOppositeParty()` — 8 cases (6 party matrix + withdraw allowed + withdraw blocked)

#### Integration tests (`apps/web/tests/integration/sharing.test.ts`)

Test DB: `DATABASE_URL_TEST` environment variable. Seed helpers per test file.

All 16 cases from TDD Section 12.2 + extend `comments-visibility.test.ts`.

Test setup:
```ts
// shared test helpers
import { seedOrg, seedUser, seedContract, seedContractAccess, seedRedline } from '../helpers/seed'
```

#### E2E tests (`apps/web/tests/e2e/sharing.spec.ts`)

All 8 cases from TDD Section 12.3. Magic link flow: create `invite_tokens` row directly in DB (Option 18A), navigate to `/api/share/invite/[token]` in Playwright — no real email required.

---

### Step 19 — Documentation updates

Update the following files to reflect the decisions made during the review:

**`tdd.md` (root)** and **`docs/features/sharing/tdd.md`**:
- Note: `party` is now sharer-controlled (not auto-derived from org membership alone)
- Note: No automatic expiry/cron in Phase 5; `expires_at` is optional and manual
- Note: Email dispatch is fire-and-forget in Phase 5; **BACKLOG (Phase 7): migrate to pg-boss**

**`prd.md` (root)**:
- Update Phase 5 description to reflect no automatic expiry

**`MEMORY.md`**:
- Add Phase 5 architecture decisions (key files, patterns)
- Add BACKLOG note for pg-boss email migration

---

## File Checklist

### New files
```
packages/db/src/schema/contract-accesses.ts
packages/db/src/schema/invite-tokens.ts
packages/db/migrations/[timestamp]_phase5_sharing.sql

apps/web/lib/enforce-opposite-party.ts
apps/web/lib/email.ts
apps/web/lib/resolve-invite-token.ts

apps/web/app/api/contracts/[contractId]/share/invite/route.ts
apps/web/app/api/contracts/[contractId]/share/access/route.ts
apps/web/app/api/contracts/[contractId]/share/access/[accessId]/route.ts
apps/web/app/api/share/invite/[token]/route.ts

apps/web/emails/layout.tsx
apps/web/emails/share-invitation.tsx
apps/web/emails/counterparty-commented.tsx
apps/web/emails/counterparty-redlined.tsx
apps/web/emails/redline-responded.tsx
apps/web/emails/access-revoked.tsx
apps/web/emails/link-expiring-soon.tsx

apps/web/components/editor/ShareDialog.tsx
apps/web/components/editor/ContractReadOnly.tsx
apps/web/components/editor/ExternalNoticeBanner.tsx

apps/web/tests/unit/sharing.test.ts
apps/web/tests/integration/sharing.test.ts
apps/web/tests/integration/helpers/seed.ts
apps/web/tests/e2e/sharing.spec.ts
```

### Modified files
```
packages/types/src/index.ts
  + CONTRACT_SHARE_ROLES, ContractShareRole
  + "withdrawn" to REDLINE_STATUSES
  + ResolveRedlineSchema updated
  - party removed from CreateRedlineSchema
  + InviteSchema, ContractAccessContext

packages/db/src/schema/index.ts
  + export contract-accesses, invite-tokens

packages/db/src/schema/sharing.ts
  + label column on external_links

packages/db/src/schema/redlines.ts
  + "withdrawn" to status type

apps/web/lib/contract-access.ts
  → full replacement: returns ContractAccessContext

apps/web/middleware.ts
  + rate limiting for /api/share/invite/*

apps/web/app/(auth)/onboarding/page.tsx
  + pending invite cookie check + bypass

apps/web/app/(app)/dashboard/page.tsx (or equivalent)
  + guest mode: fetch via contract_accesses + Create org CTA

apps/web/app/(app)/contracts/[contractId]/page.tsx
  + mobile read-only view (useMediaQuery)

apps/web/app/api/contracts/[contractId]/route.ts
apps/web/app/api/contracts/[contractId]/comments/route.ts
  + visibility filter on GET (external), force external on POST
apps/web/app/api/contracts/[contractId]/redlines/route.ts
  + statusLabel/availableActions on GET, party derived on POST
apps/web/app/api/contracts/[contractId]/export/route.ts
apps/web/app/api/contracts/[contractId]/import/route.ts
  → all updated to destructure { context } from resolveContractAccess()

apps/web/app/api/redlines/[redlineId]/route.ts
  → use resolveContractAccess(), enforceOppositeParty(), withdrawn support
  - remove local resolveRedlineAccess()

apps/web/components/editor/ContractEditor.tsx
  + wire ShareDialog, ExternalNoticeBanner

tdd.md (root)
docs/features/sharing/tdd.md
prd.md (root)
memory/MEMORY.md
```

---

## Security Checklist (verify before shipping)

- [ ] `resolveContractAccess()` checks `revoked_at IS NULL` and `expires_at > now()` on every request — not just at creation
- [ ] External session never returns internal comment content (not even count/metadata)
- [ ] External user cannot be granted `editor` role — enforced on create AND update
- [ ] `party` is never accepted from client on redline creation
- [ ] `enforceOppositeParty()` covers owner-override and internal-only-exception cases
- [ ] Magic link token: `used_at IS NULL AND expires_at > now()` both required
- [ ] Rate limit on `/api/share/invite/[token]` active
- [ ] Guest dashboard fetches only via `contract_accesses` — no org-scoped query
