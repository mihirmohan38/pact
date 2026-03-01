# Pact

Single-source contract negotiation platform with institutional AI memory. Built for in-house legal teams and SMBs who want to stop losing negotiation context.

## What it does

- **Collaborative editing** — real-time co-editing on contracts with tracked changes (redlines)
- **Comment visibility tiers** — internal-only, counterparty-visible, or external, enforced at the API layer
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
  db/         Drizzle ORM schema + migrations (shared)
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

- Node.js >= 20
- pnpm >= 10
- PostgreSQL 16 with pgvector extension

## Getting started

```bash
# Install dependencies
pnpm install

# Copy env file and fill in required values
cp .env.example .env

# Build shared packages
pnpm turbo build --filter=@pact/types --filter=@pact/logger --filter=@pact/db

# Run database migrations
pnpm db:migrate

# Start all services in development
pnpm dev
```

### Required env vars for local dev

| Variable | Description |
|---|---|
| `DATABASE_URL` | Postgres connection string |
| `BETTER_AUTH_SECRET` | Random secret (`openssl rand -base64 32`) |
| `BETTER_AUTH_URL` | App URL (`http://localhost:3000` locally) |

Everything else (Google OAuth, Sentry, Axiom, R2, Anthropic, Resend) is optional for local development.

## Development commands

```bash
pnpm dev                  # Start all apps in watch mode
pnpm turbo typecheck      # TypeScript check across all packages
pnpm turbo build          # Production build

# Testing
pnpm --filter @pact/web test:unit         # Unit tests (no DB required)
pnpm --filter @pact/web test:integration  # Integration tests (requires DATABASE_URL_TEST)
pnpm --filter @pact/web test:e2e          # Playwright E2E tests

# Database
pnpm db:generate          # Generate Drizzle migration files
pnpm db:migrate           # Apply migrations
pnpm db:studio            # Open Drizzle Studio
```

## Architecture notes

- **Comment visibility** is enforced at the SQL layer — the Yjs CRDT stores only anchor position UUIDs; comment bodies live in Postgres and are filtered on every read.
- **AI pipeline** runs asynchronously via pg-boss: when a redline is resolved, a job is enqueued to extract the clause, store a `NegotiationRecord`, and index the embedding in pgvector.
- **No Redis** — pg-boss handles all background job queuing via Postgres. This simplifies the Phase 0 infrastructure considerably.
- **exactOptionalPropertyTypes: true** is enforced across all packages — never pass `undefined` as an explicit property value.
