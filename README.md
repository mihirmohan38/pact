# Pact

Single-source contract negotiation platform with institutional AI memory. Built for in-house legal teams and SMBs who want to stop losing negotiation context.

## What it does

- **Collaborative editing** — real-time co-editing on contracts with tracked changes (redlines)
- **Comment visibility tiers** — internal-only, counterparty-visible, or group-scoped, enforced at the API layer
- **Negotiation memory** — AI that learns your org's past positions, decisions, and accepted language over time
- **Snapshots & audit trail** — point-in-time contract snapshots with full audit log
- **Secure sharing** — expiring, revocable external share links for counterparties

## Monorepo structure

```
apps/
  web/        Next.js 15 — frontend + API routes
  collab/     Hocuspocus — WebSocket CRDT collaboration server
  worker/     pg-boss consumer — async AI pipeline jobs
packages/
  db/         Drizzle ORM schema + migrations (shared by all apps)
  types/      Shared TypeScript types and Zod schemas
  logger/     Pino logger with structured LOG_EVENTS constants
```

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router) |
| Editor | Tiptap (free core) + custom extensions |
| Collaboration | Hocuspocus + Yjs (CRDT) |
| Database | PostgreSQL 16 + pgvector |
| ORM | Drizzle ORM |
| Auth | Better-Auth + organizations plugin |
| Job queue | pg-boss (Postgres-backed, no Redis) |
| AI | Anthropic Claude API |
| File storage | Cloudflare R2 |
| Observability | Pino + Axiom (logs), Sentry (errors) |
| Testing | Vitest (unit/integration), Playwright (E2E) |
| UI | shadcn/ui + Tailwind CSS v4 |

## Prerequisites

- Node.js >= 20 (enforced by `.nvmrc` and `engine-strict=true`)
- pnpm >= 10
- PostgreSQL 16 with pgvector extension (`brew install pgvector`)

## Getting started

```bash
# 1. Install dependencies
pnpm install

# 2. First-time setup (creates .env, Postgres DBs, symlinks, applies migrations)
pnpm dev:setup

# 3. Start all services
pnpm dev
```

`pnpm dev:setup` is safe to re-run — all steps are idempotent.

### How environment variables work

All secrets live in a single `.env` file at the monorepo root. The setup script creates symlinks so each app picks them up natively without any dotenv workarounds:

```
.env                          ← the real file (gitignored)
apps/web/.env.local           → ../../.env  (Next.js loads this automatically)
packages/db/.env              → ../../.env  (drizzle-kit loads this automatically)
```

In production (Vercel, Railway), set environment variables directly in the platform dashboard — no `.env` file needed.

### Required env vars for local dev

| Variable | Description |
|---|---|
| `DATABASE_URL` | Postgres connection string (e.g. `postgresql://mihir@localhost:5432/pact`) |
| `DATABASE_URL_TEST` | Test DB connection string (e.g. `postgresql://mihir@localhost:5432/pact_test`) |
| `BETTER_AUTH_SECRET` | Random secret — generate with `openssl rand -base64 32` |
| `BETTER_AUTH_URL` | App base URL (`http://localhost:3000` for local dev) |

Everything else in `.env.example` (Google OAuth, Sentry, Axiom, R2, Anthropic, Resend) is optional for local development — the server starts and auth works without them.

## Development commands

```bash
pnpm dev                  # Start all apps in watch mode
pnpm typecheck            # TypeScript check across all packages
pnpm build                # Production build

# Testing
pnpm --filter @pact/web test:unit         # Unit tests (no DB required)
pnpm --filter @pact/web test:integration  # Integration tests (requires DATABASE_URL_TEST)
pnpm --filter @pact/web test:e2e          # Playwright E2E tests

# Database
pnpm db:generate          # Generate a new Drizzle migration (run after schema changes)
pnpm db:migrate           # Apply pending migrations
pnpm --filter @pact/db db:studio  # Open Drizzle Studio (visual DB browser)
```

## Architecture notes

### Auth model
Better-Auth manages sessions, users, and org memberships. The `auth` object in `apps/web/lib/auth.ts` is server-only. Client components use `apps/web/lib/auth-client.ts` which talks to `/api/auth/*` over HTTP.

### Comment visibility
Comment visibility (`internal` | `external` | `group`) is enforced at the SQL layer — the API never returns internal comments to external users, not even as metadata. The Yjs CRDT document stores only anchor position UUIDs; all comment content lives in Postgres.

### AI pipeline
When a redline is resolved, a pg-boss job is enqueued in `apps/worker`. The worker calls the Claude API to:
1. Classify the clause type
2. Summarise the internal discussion thread
3. Store a `NegotiationRecord` with hashed clause text
4. Generate and store a 1536-dim embedding in pgvector

Future contracts retrieve semantically similar records via approximate nearest-neighbor search to generate traceable AI suggestions.

### No Redis
pg-boss handles all background job queuing via Postgres. This keeps Phase 0 infrastructure simple — no extra services to run locally or provision in prod.

### TypeScript strictness
`exactOptionalPropertyTypes: true` is enforced across all packages. Never pass `undefined` as an explicit property value — omit the key instead.
