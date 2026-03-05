# TDD — Pact: Technical Design Document

---

## 1. System Overview

Pact is a multi-tenant SaaS contract lifecycle management platform. The system has three independently deployable services organized in a Turborepo monorepo:

- **apps/web** — Next.js (App Router) application: frontend UI + HTTP API routes
- **apps/collab** — Hocuspocus server: WebSocket-based real-time CRDT collaboration
- **apps/worker** — Background job processor: AI pipeline, PDF export, email dispatch

Shared packages:
- **packages/db** — Drizzle ORM schema + migrations (single source of truth, used by all apps)
- **packages/types** — Shared TypeScript types and Zod schemas
- **packages/logger** — Pino logger with shared configuration, severity conventions, and child logger factory

---

## 2. Tech Stack

| Layer | Technology | Rationale |
|---|---|---|
| Framework | Next.js 15 (App Router) | SSR for shell/auth pages; client components for editor |
| Monorepo | Turborepo | Shared packages across services, independent deployment |
| Editor | Tiptap (free/MIT core) | ProseMirror-based, native Yjs support, extensible |
| Tracked changes | `@manuscripts/track-changes-plugin` (MIT) | Production-grade ProseMirror tracked changes, wrappable as Tiptap extension |
| Comment anchoring | Custom Tiptap extension | ~200 lines, owns the visibility model fully |
| Real-time collab | Hocuspocus (MIT) | Yjs WebSocket server with auth hooks; pairs with Tiptap |
| CRDT | Yjs | Industry-standard CRDT for collaborative text |
| Database | PostgreSQL 16 + pgvector | Relational + vector search in one system |
| ORM | Drizzle ORM | TypeScript-first, pgvector support, lightweight |
| Auth | Better-Auth + organizations plugin | Free, B2B org/membership/roles, Next.js integration |
| Job queue | pg-boss | Postgres-backed, no extra infrastructure |
| AI | Anthropic Claude API | claude-haiku-4-5 for classification; claude-sonnet-4-6 for suggestions |
| File storage | Cloudflare R2 | S3-compatible, $0 up to 10GB |
| Email | Resend + React Email | Transactional email, free tier (3k/mo) |
| PDF export | Puppeteer (in apps/worker) | Headless Chromium, pixel-perfect PDF |
| .docx import | DocxImporter (mammoth.js + JSZip + OOXML) | Two-pass: OOXML extraction for metadata + formatting, mammoth for content |
| Full-text search | PostgreSQL tsvector | Built-in, no extra service, sufficient for v1 scale |
| UI components | shadcn/ui (Radix UI + Tailwind) | Components live in your codebase; accessible, B2B aesthetic |
| Styling | Tailwind CSS | Co-located with shadcn/ui |
| Application logger | Pino (`packages/logger`) | Structured JSON logging, child loggers carry request context |
| Log aggregation | Axiom (free tier) | 500MB/day, 30-day retention; native Vercel log drain |
| Error tracking | Sentry (free tier) | 5k errors/mo; Next.js SDK auto-instruments API routes |
| Test runner | Vitest | Native ESM, same API as Jest, fast, first-class Turborepo support |
| E2E testing | Playwright | Cross-browser, handles complex DOM (Tiptap editor interactions) |
| CI/CD | GitHub Actions | 5 staged jobs; AI regression tests on daily cron only |
| Hosting | Vercel (web) + Railway (collab + worker) | Free tiers cover early stage |
| Language | TypeScript (strict mode) | Across all packages and apps |

---

## 3. Monorepo Structure

```
pact/
├── .github/
│   └── workflows/
│       ├── ci.yml              # Lint, unit, integration, E2E jobs
│       └── ai-regression.yml   # Daily cron AI regression tests
│
├── apps/
│   ├── web/                    # Next.js app
│   │   ├── app/
│   │   │   ├── (auth)/         # Login, signup, invite acceptance
│   │   │   ├── (app)/          # Authenticated app routes
│   │   │   │   ├── dashboard/  # Contract list
│   │   │   │   └── contracts/[contractId]/  # Editor view
│   │   │   ├── api/            # API route handlers
│   │   │   │   ├── auth/       # Better-Auth handler
│   │   │   │   ├── orgs/
│   │   │   │   ├── contracts/
│   │   │   │   ├── comments/
│   │   │   │   ├── redlines/
│   │   │   │   ├── snapshots/
│   │   │   │   ├── share/      # External link resolution (public)
│   │   │   │   └── ai/
│   │   │   └── share/[token]/  # External user view (public route)
│   │   ├── components/
│   │   │   ├── ui/             # shadcn/ui components (owned, not node_modules)
│   │   │   ├── editor/         # Tiptap editor + extensions
│   │   │   ├── comments/       # Comment UI components
│   │   │   └── redlines/       # Redline UI components
│   │   ├── instrumentation.ts  # Sentry server-side setup (Next.js convention)
│   │   ├── sentry.client.config.ts
│   │   ├── sentry.server.config.ts
│   │   └── tests/
│   │       ├── unit/           # Vitest unit tests
│   │       ├── integration/    # Vitest integration tests (hit real Postgres)
│   │       └── e2e/            # Playwright E2E tests
│   │           ├── editor.spec.ts
│   │           ├── comments.spec.ts
│   │           ├── sharing.spec.ts
│   │           └── redlines.spec.ts
│   │
│   ├── collab/                 # Hocuspocus server
│   │   ├── src/
│   │   │   ├── server.ts       # Hocuspocus setup + hooks
│   │   │   ├── auth.ts         # JWT validation + access check
│   │   │   ├── persistence.ts  # PostgreSQL persistence adapter
│   │   │   └── guards.ts       # Write permission enforcement
│   │   └── Dockerfile
│   │
│   └── worker/                 # Background job processor
│       ├── src/
│       │   ├── index.ts        # pg-boss setup + job registration
│       │   ├── jobs/
│       │   │   ├── extract-negotiation-record.ts
│       │   │   ├── index-clause-embedding.ts
│       │   │   ├── send-email.ts
│       │   │   └── export-pdf.ts
│       │   └── ai/
│       │       ├── classify.ts
│       │       ├── summarize.ts
│       │       └── suggest.ts
│       └── Dockerfile
│
└── packages/
    ├── db/
    │   ├── schema/             # One file per table
    │   ├── migrations/         # Drizzle-generated
    │   ├── test-helpers.ts     # truncateTables() for integration tests
    │   └── index.ts            # db client export
    ├── types/
    │   └── index.ts            # Shared interfaces + Zod schemas
    └── logger/
        └── src/
            └── index.ts        # Pino config, child logger factory, severity exports
```

---

## 4. Database Schema

All tables use UUID primary keys. All timestamps are `timestamptz`. Soft deletes where noted.

### Organizations

```sql
organizations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  slug            text NOT NULL UNIQUE,
  features        jsonb NOT NULL DEFAULT '{}',   -- feature flags per org
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
)
```

Feature flag pattern: `{ "comments": true, "redlines": false, "ai": false }`. Each phase gates behind its flag.

### Users

```sql
users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           text NOT NULL UNIQUE,
  name            text NOT NULL,
  avatar_url      text,
  created_at      timestamptz NOT NULL DEFAULT now()
)
-- Better-Auth manages sessions separately
```

### Org Memberships

```sql
org_memberships (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role            text NOT NULL CHECK (role IN ('owner', 'admin', 'member')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id)
)
```

### Contracts

```sql
contracts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title           text NOT NULL,
  contract_type   text,                          -- 'partnership', 'vendor', 'employment', etc.
  status          text NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft', 'in_review', 'negotiating', 'executed', 'archived')),
  created_by      uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz,                   -- soft delete
  search_vector   tsvector GENERATED ALWAYS AS (
                    to_tsvector('english', coalesce(title, '') || ' ' || coalesce(contract_type, ''))
                  ) STORED
)

CREATE INDEX contracts_search_idx ON contracts USING GIN (search_vector);
CREATE INDEX contracts_org_idx ON contracts (org_id) WHERE deleted_at IS NULL;
```

Yjs document state is stored by Hocuspocus using its PostgreSQL persistence adapter in a separate `hocuspocus_documents` table (managed by Hocuspocus, not custom schema).

### Contract Accesses

```sql
contract_accesses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id     uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  user_id         uuid REFERENCES users(id),     -- null for external link sessions
  role            text NOT NULL
                  CHECK (role IN ('owner', 'editor', 'commenter', 'viewer')),
  is_external     boolean NOT NULL DEFAULT false,
  granted_by      uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now()
)
```

### External Links

```sql
external_links (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id     uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  token           uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  permission      text NOT NULL CHECK (permission IN ('view', 'comment', 'redline')),
  expires_at      timestamptz,
  created_by      uuid NOT NULL REFERENCES users(id),
  revoked_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
)
```

### Comments

```sql
comments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id     uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  anchor_mark_id  uuid NOT NULL,                 -- UUID stored as ProseMirror mark in Yjs doc
  visibility      text NOT NULL
                  CHECK (visibility IN ('internal', 'external', 'group')),
  group_id        uuid REFERENCES comment_groups(id),  -- required if visibility = 'group'
  author_id       uuid NOT NULL REFERENCES users(id),
  resolved_at     timestamptz,
  resolved_by     uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now()
)

CREATE INDEX comments_contract_idx ON comments (contract_id);
CREATE INDEX comments_anchor_idx ON comments (anchor_mark_id);
```

### Comment Threads (replies)

```sql
comment_threads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  comment_id      uuid NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  author_id       uuid NOT NULL REFERENCES users(id),
  body            text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  edited_at       timestamptz
)
```

### Comment Groups

```sql
comment_groups (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name            text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now()
)

comment_group_members (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id        uuid NOT NULL REFERENCES comment_groups(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE (group_id, user_id)
)
```

### Redlines

```sql
redlines (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id     uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  mark_id         uuid NOT NULL,                 -- UUID stored as ProseMirror mark in Yjs doc
  change_type     text NOT NULL CHECK (change_type IN ('insert', 'delete', 'modify')),
  author_id       uuid REFERENCES users(id),     -- null if external/counterparty
  party           text NOT NULL CHECK (party IN ('internal', 'counterparty')),
  status          text NOT NULL DEFAULT 'pending'
                  CHECK (status IN ('pending', 'accepted', 'rejected')),
  original_text   text,
  proposed_text   text NOT NULL,
  resolved_by     uuid REFERENCES users(id),
  resolved_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
)

CREATE INDEX redlines_contract_idx ON redlines (contract_id);
CREATE INDEX redlines_status_idx ON redlines (contract_id, status);
```

### Snapshots

```sql
snapshots (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contract_id     uuid NOT NULL REFERENCES contracts(id) ON DELETE CASCADE,
  name            text NOT NULL,
  content         jsonb NOT NULL,                -- ProseMirror JSON doc
  snapshot_type   text NOT NULL DEFAULT 'manual'
                  CHECK (snapshot_type IN ('manual', 'pre_share', 'post_negotiation', 'auto')),
  created_by      uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now()
)

CREATE INDEX snapshots_contract_idx ON snapshots (contract_id, created_at);
```

### Negotiation Records

```sql
negotiation_records (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                      uuid NOT NULL REFERENCES organizations(id),
  contract_id                 uuid NOT NULL REFERENCES contracts(id),
  redline_id                  uuid REFERENCES redlines(id),
  clause_type                 text NOT NULL,
  contract_type               text,
  original_text_hash          text NOT NULL,     -- sha256 of original_text
  proposed_text_hash          text NOT NULL,     -- sha256 of proposed_text
  final_text                  text NOT NULL,
  decision                    text NOT NULL CHECK (decision IN ('accepted', 'rejected', 'modified')),
  internal_discussion_summary text,
  participants                jsonb,             -- array of user IDs involved
  created_at                  timestamptz NOT NULL DEFAULT now()
)

CREATE INDEX negotiation_records_org_idx ON negotiation_records (org_id);
CREATE INDEX negotiation_records_clause_type_idx ON negotiation_records (org_id, clause_type);
```

### Clause Embeddings

```sql
clause_embeddings (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  negotiation_record_id uuid NOT NULL REFERENCES negotiation_records(id) ON DELETE CASCADE,
  clause_text           text NOT NULL,
  embedding             vector(1536) NOT NULL,   -- Claude/OpenAI embedding dimension
  created_at            timestamptz NOT NULL DEFAULT now()
)

CREATE INDEX clause_embeddings_vector_idx ON clause_embeddings
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

### Audit Logs

```sql
audit_logs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organizations(id),
  user_id         uuid REFERENCES users(id),     -- null for system actions
  action          text NOT NULL,                 -- 'comment.created', 'redline.accepted', etc.
  resource_type   text NOT NULL,                 -- 'comment', 'redline', 'snapshot', etc.
  resource_id     uuid NOT NULL,
  metadata        jsonb,                         -- action-specific context
  ip_address      text,
  created_at      timestamptz NOT NULL DEFAULT now()
)

CREATE INDEX audit_logs_org_idx ON audit_logs (org_id, created_at DESC);
CREATE INDEX audit_logs_resource_idx ON audit_logs (resource_type, resource_id);
```

---

## 5. API Routes (apps/web)

All authenticated routes validate session via Better-Auth middleware. All responses are JSON.

### Auth
```
POST /api/auth/[...all]       Better-Auth handler (login, signup, session, org management)
```

### Organizations
```
GET    /api/orgs                        List user's organizations
POST   /api/orgs                        Create organization
GET    /api/orgs/[orgId]                Get org details
PATCH  /api/orgs/[orgId]                Update org (name, features)
POST   /api/orgs/[orgId]/invites        Invite member (sends email via Resend)
DELETE /api/orgs/[orgId]/members/[userId]  Remove member
```

### Contracts
```
GET    /api/orgs/[orgId]/contracts           List contracts (supports ?q= full-text search)
POST   /api/orgs/[orgId]/contracts           Create contract (metadata only)
GET    /api/contracts/[contractId]           Get contract metadata
PATCH  /api/contracts/[contractId]           Update metadata (title, type, status)
DELETE /api/contracts/[contractId]           Soft delete
POST   /api/contracts/[contractId]/import    Upload + parse .docx (returns Tiptap JSON)
GET    /api/contracts/[contractId]/export    Export (.docx or .pdf via Puppeteer job)
```

### Comments
```
GET    /api/contracts/[contractId]/comments          List comments (filtered by viewer's role)
POST   /api/contracts/[contractId]/comments          Create comment
PATCH  /api/comments/[commentId]                     Update (resolve, change visibility)
DELETE /api/comments/[commentId]                     Delete
POST   /api/comments/[commentId]/replies             Add reply to thread
PATCH  /api/comments/[commentId]/replies/[replyId]   Edit reply
DELETE /api/comments/[commentId]/replies/[replyId]   Delete reply
```

**Critical:** `GET /api/contracts/[contractId]/comments` must:
1. Verify user session or external link token
2. If external user: return only `visibility = 'external'` comments
3. If internal user: return all comments (internal + external + group where user is member)
4. Never return internal comment IDs, counts, or any metadata to external users

### Redlines
```
GET    /api/contracts/[contractId]/redlines          List redlines
POST   /api/contracts/[contractId]/redlines          Create redline
PATCH  /api/redlines/[redlineId]                     Accept or reject (triggers NegotiationRecord job)
```

### Snapshots
```
GET    /api/contracts/[contractId]/snapshots         List snapshots
POST   /api/contracts/[contractId]/snapshots         Create manual snapshot
GET    /api/snapshots/[snapshotId]                   Get snapshot content
GET    /api/snapshots/compare                        Diff two snapshots (?a=[id]&b=[id])
```

### External Sharing
```
POST   /api/contracts/[contractId]/share             Create external link (internal only)
DELETE /api/share/links/[linkId]                     Revoke link (internal only)
GET    /api/share/[token]                            Resolve token → contract access (public)
```

### AI
```
GET    /api/contracts/[contractId]/ai/classify       Classify clauses in contract
GET    /api/contracts/[contractId]/ai/similar        Find similar historical clauses for a clause
GET    /api/contracts/[contractId]/ai/suggestions    Stream suggestions for marked text (SSE)
```

The `/ai/suggestions` endpoint uses Server-Sent Events (SSE) to stream the Claude API response directly to the client. The left panel renders progressively as tokens arrive.

---

## 6. Hocuspocus Server (apps/collab)

The collaboration server is a standalone Node.js WebSocket server using Hocuspocus. It is deployed separately from Next.js and runs on Railway.

### Hooks

**`onAuthenticate`**
- Receives: JWT from the client (passed in WebSocket connection params)
- Validates JWT using Better-Auth's session verification
- Retrieves user's org membership and role from Postgres (via `packages/db`)
- If external link token: validates token, checks expiry, determines scope
- Attaches `{ userId, orgId, role, isExternal, linkPermission }` to connection context
- Rejects connection if unauthorized
- Logs at INFO: `{ event: 'collab.connect', userId, contractId, isExternal }`

**`onConnect`**
- Verifies user has access to the specific contract document (document name = contract UUID)
- Checks `contract_accesses` table

**`onChange` (write guard)**
- Intercepts every Yjs update before broadcasting
- Parses the update to detect new marks (comment anchors, redline marks)
- If the update contains a mark with `visibility = 'internal'` and `context.isExternal = true`: reject the update
- If the link permission is `view` or `comment` and the update contains a redline mark: reject the update
- All rejections logged at WARN: `{ event: 'collab.write_rejected', reason, userId, contractId }`
- All rejections written to `audit_logs`

**`onLoadDocument`**
- Uses Hocuspocus PostgreSQL adapter to load existing Yjs state from `hocuspocus_documents` table

**`onStoreDocument`**
- Persists Yjs state changes to `hocuspocus_documents` table
- Updates `contracts.updated_at` via a Postgres trigger or direct update

### Awareness
- Standard Yjs awareness for cursor positions and user presence
- Awareness payload includes: `{ userId, name, avatarUrl, color }`
- External users get a distinct color range in the UI

---

## 7. Security Model

### Comment Visibility Enforcement

Three layers, all must pass:

1. **Hocuspocus write guard:** External users cannot write internal-scoped comment anchor marks into the Yjs document
2. **API read filter:** `GET /api/contracts/[contractId]/comments` queries only return comments matching the caller's visibility scope. The query explicitly filters; it does not fetch-then-filter in application code.
3. **Response shape:** Internal comment data (ID, count, thread content) is never present in responses to external users. The response shape for external users does not include a field that could reveal the existence of internal comments.

### External Link Security
- Tokens are UUIDs (v4), not sequential or guessable
- Expiry is enforced server-side on every request, not just at link creation
- Revoked links (`revoked_at IS NOT NULL`) are rejected immediately
- Link permission scope is enforced at both the API layer and Hocuspocus

### Audit Logging
All of the following events are logged to `audit_logs`:
- Comment created (with visibility scope)
- Comment visibility changed
- Redline created, accepted, rejected
- External link created, accessed, revoked
- Snapshot created
- External user connected (with link token and IP)

### API Security
- All internal API routes require a valid Better-Auth session
- Contract-level authorization: verify user has access to the specific contract before any operation
- Org-level authorization: verify user is a member of the org before any org-level operation
- Rate limiting on external link resolution endpoint (prevent token brute-force)

---

## 8. Observability

### Logger (`packages/logger`)

All three apps (`web`, `collab`, `worker`) import from `packages/logger`. The package exports:

- A root Pino logger configured for JSON output in production, pretty-print in development
- A `createChildLogger(context)` factory that attaches structured context to every log line
- Severity level exports as typed constants

**Usage pattern in apps:**
```typescript
// In an API route handler
const log = createChildLogger({ contractId, userId, requestId })
log.info({ event: 'comment.created', visibility })
log.error({ event: 'job.failed', jobId, err })
```

**Severity conventions (enforced across all apps):**

| Level | When to use | Examples |
|---|---|---|
| `ERROR` | Unhandled exceptions, job failures after max retries, security violations, Claude API errors | `collab.write_rejected` (internal comment by external user), `job.exhausted` |
| `WARN` | Job retry attempt (with attempt number), external API slow response, approaching rate limits | `job.retry`, `claude.slow_response` |
| `INFO` | Job started/completed (with duration), contract exported, snapshot created, external link accessed | `job.complete`, `contract.exported`, `link.accessed` |
| `DEBUG` | Hocuspocus connection events, Yjs update broadcasts — development only, never in production | `collab.yjs_update`, `collab.awareness_update` |

**Rule:** `DEBUG` logs must never appear in production. The logger package configures `level: process.env.NODE_ENV === 'production' ? 'info' : 'debug'` and this is not overridable per-app.

### Log Aggregation (Axiom)

- `apps/web`: Vercel log drain to Axiom — zero configuration, all Next.js server logs ship automatically
- `apps/collab` and `apps/worker`: Pino Axiom transport (`pino-axiom`) configured in `packages/logger`
- All three apps tag logs with `service: 'web' | 'collab' | 'worker'` and `env: 'production' | 'development'`
- Axiom dataset: `pact-logs` (single dataset, filter by `service` field)

### Error Tracking (Sentry)

- `apps/web`: Next.js Sentry SDK (`@sentry/nextjs`) — auto-instruments API routes, React error boundaries, and server components. Source maps uploaded on Vercel deploy.
- `apps/collab` and `apps/worker`: `@sentry/node` with manual exception capture in job handlers and Hocuspocus error hook
- All three share the same Sentry DSN (single project, use `environment` tag to separate)
- Sentry is initialized before any other setup in each app's entry point
- Unhandled promise rejections in `apps/worker` are caught globally and reported to Sentry before process exit

**Rule:** Every `log.error()` call must be accompanied by a corresponding Sentry capture if it represents an unhandled condition. Log + Sentry are not interchangeable — logs are for operational search, Sentry is for alerting and stack traces.

---

## 9. Design System

### Component Library (shadcn/ui)

Components are installed via the shadcn/ui CLI (`npx shadcn@latest add [component]`), which copies source into `apps/web/components/ui/`. These components are owned code — not a versioned dependency. All components are built on Radix UI primitives (keyboard navigation, ARIA, focus trapping handled correctly).

Core components used in Pact:
- `Dialog` — confirmation modals (accept/reject redline, delete contract)
- `Popover` — comment bubble trigger
- `Sheet` — AI left panel (slides in from left on desktop, full-screen on mobile)
- `Dropdown` — context menus (comment visibility selector, export format)
- `Tooltip` — redline author attribution, comment timestamps
- `Badge` — redline status (pending / accepted / rejected), comment visibility label
- `Tabs` — snapshot compare view (side-by-side / unified diff)
- `Separator` — comment thread dividers

### Styling

Tailwind CSS. Configuration lives in `apps/web/tailwind.config.ts`. No CSS Modules, no styled-components.

Design tokens (colors, spacing, radii) are defined in the Tailwind config and used consistently across all components. The shadcn/ui CSS variables pattern (`--background`, `--foreground`, etc.) is used for light/dark mode compatibility from the start, even if dark mode is not implemented in v1.

### Document Typography

The contract editor viewport is styled to feel like a physical document, not a web form. This is deliberate positioning against Google Docs chaos.

**Editor viewport:**
```
- Background: #f5f5f4 (warm gray canvas)
- Document surface: white (#ffffff), box-shadow: 0 1px 3px rgba(0,0,0,0.12)
- Max content width: 680px, centered
- Vertical padding: 64px top, 96px bottom (room for toolbar + AI panel)
```

**Typography:**
```
- Document body font: "Lora" (Google Fonts, serif) — loaded via next/font
- Document body size: 16px, line-height: 1.75
- Heading fonts: Lora, sized proportionally (h1: 24px, h2: 20px, h3: 18px)
- UI chrome font: "Inter" (next/font/google) — all navigation, panels, toolbars
- Monospace (clause IDs, tokens): "JetBrains Mono" or system monospace
```

**Comment and redline visual language:**
- Internal comment bubbles: blue (`--color-comment-internal: #3b82f6`)
- External comment bubbles: amber (`--color-comment-external: #f59e0b`)
- Group comment bubbles: violet (`--color-comment-group: #8b5cf6`)
- Redline insertion: green background (`#dcfce7`), green text (`#166534`)
- Redline deletion: red background (`#fee2e2`), red strikethrough (`#991b1b`)

### Mobile Design

The Tiptap editor is not rendered on mobile. On viewports narrower than `768px`:

- Contracts are rendered as read-only formatted HTML (no contenteditable)
- All redlines are visible (color-coded insertions/deletions as static markup)
- External comments are visible and readable; internal comments follow the same visibility rules
- Accept/reject buttons are rendered for pending redlines if the user has `editor` or `owner` role
- A persistent banner: "Open on a larger screen to edit or add comments"
- The AI left panel is not available on mobile (deferred to Phase 8 mobile iteration)

Mobile read-only is built as a separate rendering path in `apps/web/app/share/[token]/` (Phase 5) and the authenticated contract view (responsive breakpoint, Phase 5).

---

## 10. Testing Strategy

### Test Runner (Vitest)

Vitest is configured at the Turborepo root (`vitest.workspace.ts`) and picks up test configs from each package and app. All test files use the `.test.ts` or `.spec.ts` suffix.

```typescript
// vitest.workspace.ts (root)
export default defineWorkspace([
  'packages/*/vitest.config.ts',
  'apps/*/vitest.config.ts',
])
```

Unit and integration tests are co-located with source in `tests/unit/` and `tests/integration/` directories per app. Test utilities and fixtures live in `packages/db/test-helpers.ts`.

### E2E Testing (Playwright)

Playwright tests live in `apps/web/tests/e2e/`. They run against a live Next.js dev server and a real Postgres test database.

Key E2E test files:
- `editor.spec.ts` — load editor, type content, verify persistence
- `comments.spec.ts` — create internal comment, verify not visible as external user
- `sharing.spec.ts` — create external link, open as counterparty, verify permission enforcement
- `redlines.spec.ts` — create redline, accept/reject, verify NegotiationRecord created

Playwright is configured for Chromium only in CI (Firefox added when E2E suite is stable).

### Integration Test Database

A dedicated `pact_test` Postgres database is used for all integration tests. Setup:

1. The `pact_test` database is created once and migrations are applied via `packages/db/test-helpers.ts:runMigrations()`
2. Each test file that touches the database calls `truncateTables(['contracts', 'comments', ...])` in `beforeEach`
3. `packages/db/test-helpers.ts` exports `truncateTables(tables: string[])` — a typed helper that issues `TRUNCATE ... RESTART IDENTITY CASCADE` for the specified tables
4. pgvector is enabled on `pact_test` (same as production); no mocking of the vector index

In CI, a Postgres service container is used (see Section 11 — CI/CD Pipeline).

### Test Coverage

Vitest's built-in coverage via `@vitest/coverage-v8`. Coverage is reported on every PR but does not block merge (coverage thresholds are enforced only after Phase 3, once the core system is stable).

Target coverage floors (enforced from Phase 3 onwards):
- `packages/db`: 80% (query functions, visibility filters)
- `apps/web/api`: 70% (route handlers, auth middleware)
- `apps/collab/src/guards.ts`: 90% (write guard is critical path)
- `apps/worker/src/jobs`: 70% (job handlers)

---

## 11. CI/CD Pipeline

GitHub Actions. Five staged jobs. Each job only runs if the preceding required jobs pass.

### Job 1 — Lint + Type Check (every commit, ~30s)
```yaml
- run: pnpm turbo lint
- run: pnpm turbo typecheck   # tsc --noEmit across all packages
```
Blocks all subsequent jobs if it fails.

### Job 2 — Unit Tests (every commit, ~1–2min)
```yaml
- run: pnpm turbo test:unit
```
Runs Vitest unit tests across all packages and apps. No Postgres required. Fast.

### Job 3 — Integration Tests (every PR, ~3–5min)
```yaml
services:
  postgres:
    image: pgvector/pgvector:pg16
    env:
      POSTGRES_DB: pact_test
      POSTGRES_PASSWORD: test
- run: pnpm turbo test:integration
```
Uses a Postgres + pgvector service container. Runs Vitest integration tests. The `DATABASE_URL` env var points to the Actions container.

### Job 4 — E2E Tests (on merge to main, ~10–15min)
```yaml
- run: pnpm playwright install chromium
- run: pnpm turbo test:e2e
```
Playwright tests against a Next.js dev server. Runs only on merge to `main`, not on PRs, to keep PR feedback fast.

### Job 5 — AI Regression Tests (daily cron at 02:00 UTC)
```yaml
on:
  schedule:
    - cron: '0 2 * * *'
```
Runs the Claude API regression suite (clause classification accuracy, suggestion traceability, similarity search correctness). Isolated from the PR pipeline to avoid Claude API costs on every push. Results posted to a dedicated Slack/email alert if any assertion fails.

---

## 12. AI Pipeline (apps/worker)

### Job Types (pg-boss)

**`extract-negotiation-record`**
- Triggered by: `PATCH /api/redlines/[redlineId]` (accept or reject)
- Input: `{ redlineId, contractId, orgId }`
- Steps:
  1. Fetch redline record + status from Postgres
  2. Fetch comment thread anchored to the same text range (for internal discussion)
  3. Call Claude API (haiku): summarize the discussion thread
  4. Determine clause type via `classify-clause` step
  5. Create `NegotiationRecord` in Postgres
  6. Enqueue `index-clause-embedding` job with the record ID
- Idempotency: `INSERT INTO negotiation_records ... ON CONFLICT (redline_id) DO NOTHING`

**`index-clause-embedding`**
- Triggered by: completion of `extract-negotiation-record`
- Input: `{ negotiationRecordId }`
- Steps:
  1. Fetch NegotiationRecord
  2. Call Claude API to generate embedding for `final_text`
  3. Store in `clause_embeddings` with pgvector
- Idempotency: `INSERT INTO clause_embeddings ... ON CONFLICT (negotiation_record_id) DO NOTHING`

**`send-email`**
- Triggered by: external link creation, comment on external doc, redline by counterparty
- Input: `{ to, subject, templateId, templateData }`
- Uses Resend API with React Email templates

**`export-pdf`**
- Triggered by: `GET /api/contracts/[contractId]/export?format=pdf`
- Input: `{ contractId, snapshotId?, includeRedlines, includeComments, visibilityScope }`
- Steps:
  1. Fetch ProseMirror JSON (current doc or snapshot)
  2. Render to HTML server-side
  3. Launch Puppeteer, load HTML, print to PDF
  4. Upload PDF to R2
  5. Return signed R2 URL to the requesting client

### Claude API Usage

| Job | Model | Purpose |
|---|---|---|
| Clause classification | claude-haiku-4-5 | Fast, cheap, structured output |
| Discussion summarization | claude-haiku-4-5 | Summarize comment threads |
| Clause suggestion (streaming) | claude-sonnet-4-6 | Higher quality, streamed via SSE to left panel |

All Claude API calls use structured output (JSON mode) with explicit schemas. No free-form generation where structured data is expected.

Suggestion responses must include `source_record_ids` — references to the NegotiationRecord IDs used to generate the suggestion. This enforces traceability and prevents hallucination from passing undetected.

---

## 13. Development Phases

Each phase produces a deployable, usable artifact. Features within a phase are gated by the org feature flag until the phase is stable.

### Phase 0 — Foundation ✅ COMPLETE
**Goal:** Monorepo running, auth working, basic org model, deploy pipeline live, observability from day 1.

**Completed deliverables:**
- ✅ Turborepo monorepo — `apps/web`, `apps/collab` (stub), `apps/worker` (stub), `packages/db`, `packages/types`, `packages/logger`
- ✅ Next.js 15 (App Router) with Better-Auth — email/password + Google OAuth; organizations plugin; middleware route protection
- ✅ Auth pages: login, signup
- ✅ API routes: `POST /api/auth/[...all]`, `GET/POST /api/orgs/[orgId]/contracts`, `POST /api/orgs/[orgId]/invites`
- ✅ Dashboard page (placeholder — contract list UI is Phase 1)
- ✅ Drizzle schema — **all tables defined** (auth, contracts, contract_accesses, comments, comment_groups, comment_group_members, comment_threads, redlines, external_links, snapshots, negotiation_records, clause_embeddings, audit_logs); schema is complete even though most tables are unused until later phases
- ✅ Tailwind CSS v4 with design tokens: comment/redline color variables, editor canvas/surface CSS classes, paper aesthetic groundwork
- ✅ Inter + Lora fonts loaded via `next/font/google`
- ✅ Sentry SDK — `sentry.client.config.ts`, `sentry.server.config.ts`, `instrumentation.ts` (production-only, DSN-gated)
- ✅ GitHub Actions CI — `ci.yml` (5 jobs: lint-typecheck, unit, integration, e2e, manual trigger), `ai-regression.yml` (daily cron)
- ✅ `packages/db/src/test-helpers.ts` — `truncateTables()`, `truncateAllTables()`, `runMigrations()`
- ✅ Vitest workspace — `vitest.config.ts` (shared) + `vitest.workspace.ts` (unit + integration projects)
- ✅ Feature flags — `hasFeature()`, `enableFeature()`, `disableFeature()` pure functions; 11 unit tests passing
- ✅ `packages/logger` — Pino with `createChildLogger()`, `LOG_EVENTS` constants, `exactOptionalPropertyTypes`-safe
- ✅ `packages/types` — all shared enums, types, and Zod schemas (CreateContractSchema, CreateCommentSchema, CreateRedlineSchema, etc.)
- ✅ README

**Deferred to Phase 1:**
- shadcn/ui component installation (CLI adds components at Phase 1 when editor UI is built)
- Contract list UI (dashboard shows placeholder)
- Vercel + Railway deployment (infra setup)
- Axiom log drain + Pino transport configuration (env vars stubbed in `.env.example`)
- Error boundary component wrapping app shell

**Phase 0 verification:**
- `pnpm turbo typecheck` → 9/9 tasks successful
- `pnpm --filter @pact/web test:unit` → 11/11 tests passing

### Phase 1 — Core Editor + .docx Import
**Goal:** Single-user editing with document import/export. No real-time, no comments.

Deliverables:
- Tiptap editor in Next.js (client component)
- Editor viewport styled: warm gray canvas, white document surface, `max-width: 680px`, box shadow
- Lora serif font loaded via `next/font/google`, applied to the editor content area
- mammoth.js .docx → Tiptap JSON import pipeline
- .docx export from Tiptap JSON
- Contract document saved to Hocuspocus (single-user mode, persistence from day 1)
- `apps/collab` Hocuspocus server deployed (auth hook validates session, logger integrated)
- Sentry error capture in `apps/collab` error hook
- Feature flag: `editor`
- E2E test: load editor, type content, reload, verify persistence (Playwright, `editor.spec.ts`)
- Integration test: upload .docx, assert Tiptap JSON output matches expected structure

### Phase 2 — Internal Comments
**Goal:** Replace the "leave comments in Google Docs then delete before sending" workflow. Dogfooding begins.

Deliverables:
- Custom Tiptap comment anchor extension (marks a text range with a UUID)
- Comment bubble UI: blue for internal (`--color-comment-internal`)
- `comments` and `comment_threads` tables
- Comment creation (internal-only in this phase, visibility enforcement already in schema)
- Comment thread display in editor sidebar (Sheet component)
- Comment resolution
- `comment_groups` table (schema only, UI deferred)
- Feature flag: `comments`
- All comment isolation unit tests passing
- Integration test: create internal comment, fetch as external user, assert zero comments returned and no internal IDs in response body
- Log at INFO on every comment creation: `{ event: 'comment.created', visibility, contractId, userId }`

### Phase 3 — Real-Time Collaboration
**Goal:** Multiple internal users can edit, comment, and see each other simultaneously.

Deliverables:
- Hocuspocus auth hook (full implementation: JWT validation, contract access check)
- Hocuspocus `onChange` write guard (enforce write permissions per mark type)
- Yjs + `@tiptap/extension-collaboration` connected to Hocuspocus
- Cursor/presence awareness (internal users only in this phase, distinct colors)
- Concurrent edit conflict resolution (handled by Yjs CRDT automatically)
- Feature flag: `realtime`
- Integration test: Hocuspocus auth hook — connect with valid JWT (accepted), connect with expired token (rejected), write internal mark as external user (rejected + audit log entry)
- GitHub Actions Job 3 (integration tests with Postgres service container) configured and passing
- Coverage reporting enabled; floors not yet enforced

### Phase 4 — Redlines + Accept/Reject + Unified Annotations
**Goal:** Structured tracked changes with party attribution, accept/reject workflow, and a unified annotation system (comments + redlines).

**Executed before Phase 3 (real-time collab) — single-user track changes first.**

Deliverables:
- Custom `InsertionMark` + `DeletionMark` Tiptap extensions (replaces `@manuscripts/track-changes-plugin` — we own the code, full control)
- Redline visualization: green insertions (`#dcfce7`/`#166534`), red deletions (`#fee2e2`/`#991b1b`)
- `redlines` + `redline_threads` tables (threads enable discussion on redline cards)
- Three editor modes: Editing (direct edits), Suggesting (track changes), Viewing (read-only)
- Suggesting mode intercepts keystrokes: deletions become DeletionMarks, insertions become InsertionMarks
- Unified `AnnotationCard` component renders both comment and redline cards (shared panel, shared positioning)
- `AnnotationsPanel` replaces `CommentsPanel` — single scrollable list with filter chips (All/Comments/Suggestions)
- Accept/reject per-redline (tick/cross on card) + bulk "Accept all" / "Reject all"
- Accept/reject logic: removes marks + manipulates document text (accept insert = keep, reject insert = delete, accept delete = delete text, reject delete = keep)
- Redline threads: users can reply/discuss on redline cards before accepting/rejecting
- API routes: GET/POST `/api/contracts/[id]/redlines`, PATCH `/api/redlines/[id]`, POST `/api/redlines/[id]/replies`
- All redline mutations audited (`redline.created`, `redline.accepted`, `redline.rejected`, `redline.bulk_accepted`, `redline.bulk_rejected`, `redline.reply_created`)
- .docx export: "Clean" (no markup) or "With track changes" (pending redlines as `w:ins`/`w:del` OOXML)
- Feature flag: `redlines`
- Unit tests: Zod schema validation, annotation type converters, extension commands
- Integration test: accept a redline, assert DB status updated with resolved_by/resolved_at

**BACKLOG (deferred from Phase 4 to Phase 7):**
- `apps/worker` service deployment with pg-boss
- `extract-negotiation-record` job (triggered on redline resolution)
- `index-clause-embedding` job (embed final clause text into pgvector)
- Sentry capture on job failure after max retries
- Resolution data is recorded directly in the `redlines` table (resolved_by, resolved_at, status) — the async NegotiationRecord pipeline gets wired up when AI is built in Phase 7.

### Phase 5 — Controlled Sharing + External Access
**Goal:** Send a link to a counterparty. They see the contract, can comment or redline (based on scope). They cannot see internal comments.

Deliverables:
- `external_links` table
- External link creation UI (Dropdown for permission scope, optional expiry date picker)
- Public route: `app/share/[token]` (no auth required, resolves via token)
- External user session (token-based, not Better-Auth session)
- External user sees only `visibility = 'external'` comments (amber bubbles: `--color-comment-external`)
- External user's writes validated by Hocuspocus `onChange` guard
- **Mobile read-only view** in `app/share/[token]` and authenticated contract view (`< 768px`):
  - Contract rendered as formatted HTML, no Tiptap
  - Redlines visible as static color-coded markup
  - Accept/reject buttons for eligible users
  - "Open on a larger screen to edit or add comments" banner
- Resend email templates (React Email): link-shared, counterparty-commented, counterparty-redlined
- Signed URL expiry enforcement on every token resolution
- Rate limiting on `GET /api/share/[token]`
- Feature flag: `sharing`
- All external link permission enforcement integration tests passing
- E2E test: create link, open in Playwright as external user, assert internal comments not visible, assert redline rejected if scope is `comment` (`sharing.spec.ts`)

### Phase 6 — Snapshots + Compare + PDF + Search
**Goal:** Version history, export, and searchable contract library.

Deliverables:
- `snapshots` table
- Manual snapshot creation UI
- Auto-snapshot on: `pre_share` (before external link created), `post_negotiation` (after all redlines resolved)
- Snapshot timeline view (Tabs component: list vs timeline)
- Snapshot diff view (side-by-side comparison, Tabs: `side-by-side` / `unified`)
- PDF export via `export-pdf` pg-boss job → Puppeteer → R2 upload → signed URL returned
- `search_vector` tsvector on `contracts` + full-text search UI on contract list
- Feature flag: `snapshots`
- Integration test: create 5 snapshots with redlines between them, compare snapshot 1 vs 5, assert diff matches accepted/rejected changes
- E2E test: full-text search for contract by title keyword, assert correct result

### Phase 7 — AI Pipeline
**Goal:** Clause classification, risk flagging, and negotiation memory extraction running in production.

Deliverables:
- Claude API integration fully wired in `apps/worker`
- `classify` job: on-demand analysis of all clauses in a contract (triggered by user action, not on open)
- `extract-negotiation-record` job: triggered on every redline resolution (already stubbed in Phase 4)
- `index-clause-embedding` job: embed final clause text into pgvector (already stubbed in Phase 4)
- `negotiation_records` and `clause_embeddings` tables populated from real dogfood usage
- `GET /api/contracts/[contractId]/ai/classify` endpoint returning structured clause analysis
- Feature flag: `ai`
- GitHub Actions Job 5 (AI regression — daily cron) configured:
  - Clause classification accuracy test (known input → expected clause type)
  - Suggestion traceability test (source_record_ids present and valid)
  - Similarity search cosine threshold test (> 0.85)
- Sentry alert configured: any AI regression test failure triggers a high-priority Sentry issue

### Phase 8 — AI Memory UI
**Goal:** The memory engine is surfaced to users in the editor left panel with streaming responses.

Deliverables:
- Editor left panel (Sheet component, slides in from left on desktop):
  - Clause summary (streamed from Claude via SSE)
  - Risk flags (from `classify` job output)
  - "In prior contracts" section — historical outcomes from `negotiation_records`
  - Suggestion display with traceability: "Based on 7 prior agreements — [view sources]"
- `GET /api/contracts/[contractId]/ai/suggestions` — SSE endpoint streaming Claude tokens
- `GET /api/contracts/[contractId]/ai/similar` — JSON endpoint, similar clause retrieval with outcomes
- Hallucination guard: suggestions without `source_record_ids` are not rendered; an error state is shown instead
- Feature flag: `ai_suggestions`
- E2E test: click "Analyze contract", assert left panel appears and streams content, assert suggestion panel shows source attribution

---

## 14. Docx Ingestion System

### Architecture: DocxImporter (`apps/web/lib/docx-importer.ts`)

The `DocxImporter` class is the single abstraction point for all `.docx` ingestion. It is server-only (imported only by API routes) and uses a two-pass architecture:

**Pass 1 — OOXML extraction (via JSZip + regex parsing):**
- Opens the `.docx` ZIP archive using JSZip.
- Reads `docProps/core.xml` → extracts `DocxMetadata` (author, lastModifiedBy, createdAt, modifiedAt).
- Reads `word/document.xml` → builds a `Map<paragraphIndex, ParagraphFormat>` containing: text alignment (`w:jc`), paragraph spacing (`w:spacing`), line height, and paragraph-level font size (`w:sz` in half-points).

**Pass 2 — Content conversion (via mammoth):**
- Runs `mammoth.convertToHtml({ buffer }, { styleMap })` with enhanced style maps:
  - `"u => u"` — preserves Word underline as `<u>` (critical for legal defined terms)
  - `"strike => s"` — preserves strikethrough
- Runs `generateJSON(html, extensions)` using the same extension set as the editor (including `ParagraphFormatting`, `FontSize`, `FontFamily`, `TextAlign`, `Underline`).

**Post-process:**
- Walks all paragraph/heading nodes in the Tiptap JSON by index.
- Injects OOXML formatting attrs (`textAlign`, `lineHeight`, `spacingBefore`, `spacingAfter`, `fontSize`) from the `ParagraphFormat` map.
- Paragraph index in OOXML matches Tiptap node index because mammoth preserves paragraph order exactly.

**Return type:**
```typescript
interface ImportResult {
  content: JSONContent;   // ready for editor.commands.setContent()
  metadata: DocxMetadata; // author, dates
}
```

### Tiptap Schema Extensions (Phase 1.5)

Three new extensions were added to support rich formatting storage in Yjs:

| Extension | File | Purpose |
|---|---|---|
| `ParagraphFormatting` | `extensions/ParagraphFormatting.ts` | Extends Paragraph node with `lineHeight`, `spacingBefore`, `spacingAfter`, `fontSize` attrs |
| `FontSize` | `extensions/FontSize.ts` | Adds `fontSize` attr to TextStyle marks (inline run-level font size) |
| `FontFamily` | `extensions/FontFamily.ts` | Adds `fontFamily` attr to TextStyle marks (schema-only in Phase 1) |

`ParagraphFormatting` replaces StarterKit's default Paragraph node. The editor configures `StarterKit.configure({ paragraph: false })` and adds `ParagraphFormatting` separately. The same configuration is used in `generateJSON` inside `DocxImporter`.

**Important:** `GENERATE_JSON_EXTENSIONS` in `docx-importer.ts` must be kept in sync with the extensions array in `ContractEditor.tsx`. When a new Tiptap extension is added to the editor, add it to the importer too — otherwise imported documents will have marks the server-side schema doesn't recognise, causing silent data loss.

### Dashboard Import: sessionStorage Handoff

When a `.docx` is uploaded from the dashboard (`NewContractDialog`), the import API returns the Tiptap JSON in the response. The dialog stores it in `sessionStorage` under `pact-import-${contractId}` before navigating to the editor. `ContractEditor` reads and applies it on the first `"connected"` event (only if the Yjs doc is empty), then clears the sessionStorage entry.

This avoids a DB column for pending imports (simpler) while being reliable for single-user Phase 1. For multi-user Phase 2, consider migrating to a DB-backed approach (see Phase 2A below).

### Pagination: Batch Transaction Architecture

The `repaginate()` function in `extensions/Page.ts` was rewritten to apply the full layout in one ProseMirror transaction per `requestAnimationFrame`, replacing the previous single-move-per-rAF approach. This eliminates the visible "rapid-scroll" effect on large imports.

Algorithm:
1. Measure ALL block heights (getBoundingClientRect + computedStyle.marginBottom) before any dispatch.
2. Walk blocks in order, accumulating height. Split pages at `PAGE_CONTENT_HEIGHT` (931px).
3. Compare computed distribution against current distribution via node identity. If identical → stable, no dispatch.
4. If changed → `tr.replaceWith(0, doc.content.size, Fragment.from(newPageNodes))` — one transaction, one DOM update.

---

## 15. Docx Ingestion — Future Phases (Phase 2+)

### Phase 2A — Comment Ingestion

**Goal:** Import Word comments (review annotations) into Pact's comment system.

**OOXML source:** `word/comments.xml` contains comment threads:
```xml
<w:comment w:id="1" w:author="Jane Smith" w:date="2024-03-01T10:00:00Z">
  <w:p><w:r><w:t>This clause needs revision.</w:t></w:r></w:p>
</w:comment>
```
Comment references are inline in `word/document.xml` as `<w:commentReference w:id="1"/>` inside a run, pinpointing the text the comment is anchored to.

**Implementation plan:**
1. In `DocxImporter.import()`, read `word/comments.xml` and parse all `<w:comment>` elements.
2. Read `word/document.xml` to find `<w:commentReference>` positions and map them to paragraph/character indices.
3. During `injectFormatting()`, also inject comment anchor marks at the correct Tiptap positions.
4. Return `comments: ImportedComment[]` in `ImportResult`.
5. In the import API route (`POST /api/contracts/[id]/import`), insert `comments` rows into the DB (one per thread, with a generated `anchor_mark_id`).
6. The UI's existing comment panel (Phase 2 editor feature) picks them up automatically.

**Schema impact:** None — the `comments` and `comment_threads` tables already support all required fields.

**Multi-user note:** With multi-user support, the sessionStorage handoff becomes a race (two users importing simultaneously). Migrate to storing pending import JSON in a `contracts.pending_import_json JSONB` column and clearing it server-side after the editor first loads.

### Phase 2B — Track Changes Ingestion

**Goal:** Import Word track changes (revision marks) into Pact's redline system.

**OOXML source:** Track changes are inline in `word/document.xml` as `<w:ins>` (insertion) and `<w:del>` (deletion) elements:
```xml
<w:ins w:id="5" w:author="John Doe" w:date="2024-03-02T14:00:00Z">
  <w:r><w:t>proposed new text</w:t></w:r>
</w:ins>
<w:del w:id="6" w:author="John Doe" w:date="2024-03-02T14:00:00Z">
  <w:r><w:delText>old text</w:delText></w:r>
</w:del>
```

**Implementation plan:**
1. During OOXML parsing in `DocxImporter`, detect `<w:ins>` / `<w:del>` elements.
2. Map them to `@manuscripts/track-changes-plugin` marks in the Tiptap JSON with the author identity.
3. Return `trackChanges: ImportedRevision[]` in `ImportResult`.
4. In the import route, insert `redlines` rows and create the counterparty author record if it doesn't exist.
5. The existing redlines UI (Phase 2 editor feature) surfaces them automatically.

### Phase 2C — Per-Run Font Sizes and Font Families

**Goal:** Preserve inline font sizes and font families within paragraphs (not just paragraph-level defaults).

**OOXML source:** Within each `<w:r>` (run) in `word/document.xml`, `<w:rPr>` carries per-run properties:
```xml
<w:r>
  <w:rPr>
    <w:sz w:val="28"/>               <!-- 14pt -->
    <w:rFonts w:ascii="Times New Roman"/>
  </w:rPr>
  <w:t>Important term</w:t>
</w:r>
```

**Implementation plan:**
1. Extend OOXML parsing to iterate runs within each paragraph.
2. For each run with a non-default `<w:sz>`, inject a `textStyle` mark with `fontSize` (using the existing `FontSize` extension — already in schema).
3. For each run with `<w:rFonts>`, inject a `textStyle` mark with `fontFamily` (using the existing `FontFamily` extension — already in schema).
4. No new Tiptap extensions needed — the schema is ready.

### Phase 2D — Revision History Snapshots

**Goal:** Create Pact snapshots from Word revision history if the document was saved with tracked changes accepted/rejected at multiple points.

**OOXML source:** `docProps/app.xml` and revision metadata in `word/document.xml`.

**Implementation plan:** TBD — depends on what revision data Word actually stores. May require opening multiple saved versions of the document (via numbered filenames in complex `.docx` packages).

---

## 16. Architectural Constraints and Non-Negotiables

These constraints must not be violated as the codebase grows:

1. **Single Drizzle schema in `packages/db`.** All apps import from this package. No table definitions outside of it. Schema changes go through Drizzle migrations, never raw `ALTER TABLE` in production.

2. **Comment content never travels through the Yjs/CRDT layer.** Only anchor mark UUIDs are in the Yjs document. All comment bodies, threads, and visibility flags are in Postgres. This is the architectural guarantee of internal comment isolation.

3. **Server-side visibility filtering is never optional.** The `GET /api/contracts/[contractId]/comments` query must filter at the SQL level, not in application code. An application-code filter is acceptable as an additional safety layer, never as the primary enforcement mechanism.

4. **All AI suggestions must include `source_record_ids`.** Suggestions without traceable sources must not be returned to the user. This is enforced in the Claude API call schema and validated before the API response is sent.

5. **All jobs must be idempotent.** pg-boss retries failed jobs. Every worker job must handle being run twice with the same input without creating duplicate records (use `INSERT ... ON CONFLICT DO NOTHING` or equivalent).

6. **Feature flags are per-org, not per-deployment.** New features roll out to specific orgs first. The flag is checked at the API layer, not just the UI layer.

7. **Audit logs are append-only.** No update or delete operations on `audit_logs`. If a logging operation fails, it must not fail the primary operation — log failures are captured to stderr and do not propagate.

8. **`DEBUG` logs never reach production.** The `packages/logger` package sets the minimum level based on `NODE_ENV`. This is not overridable at the app level.

9. **Every `log.error()` paired with Sentry capture.** Application logs (Axiom) and error tracking (Sentry) serve different purposes and must both be used for unhandled conditions. Neither replaces the other.

10. **Coverage floor on `guards.ts` is 90%, enforced in CI.** The Hocuspocus write guard is the last line of defense for internal comment isolation. It must be comprehensively tested and coverage enforced in the pipeline.
