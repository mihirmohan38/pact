# Pact

Single-source contract negotiation platform with institutional AI memory. Built for in-house legal teams and SMBs who want to stop losing negotiation context.

## What it does

- **Collaborative editing** — real-time co-editing on contracts with tracked changes (redlines)
- **Comment visibility tiers** — internal-only, counterparty-visible, or group-scoped, enforced at the API layer
- **Negotiation memory** — AI that learns your org's past positions, decisions, and accepted language over time
- **Snapshots & audit trail** — point-in-time contract snapshots with full audit log
- **Secure sharing** — expiring, revocable external share links for counterparties

---

## Architecture

Pact runs as three independent services that share one PostgreSQL database. Understanding this is essential before you start — it explains why `pnpm dev` starts multiple processes.

```mermaid
graph TD
    Browser["🌐 Browser"]

    subgraph "Vercel (HTTP)"
        Web["apps/web\nNext.js 15\nFrontend + API routes"]
    end

    subgraph "Fly.io (WebSocket)"
        Collab["apps/collab\nHocuspocus\nReal-time CRDT server"]
    end

    subgraph "Future (Background)"
        Worker["apps/worker\npg-boss consumer\nAI pipeline jobs"]
    end

    subgraph "PostgreSQL"
        DB["Single database\n─────────────\ncontracts\ncomments\nredlines\nsessions\nnegotiation_records\nclause_embeddings (pgvector)"]
    end

    Browser -->|"HTTP/REST\n(contract data, comments, redlines)"| Web
    Browser -->|"WebSocket\n(live edits, cursor positions)"| Collab
    Web -->|"Drizzle ORM"| DB
    Collab -->|"Drizzle ORM"| DB
    Worker -->|"Drizzle ORM"| DB
    Web -->|"pg-boss enqueue"| DB
    Worker -->|"pg-boss dequeue"| DB
    Worker -->|"Claude API"| Anthropic["☁️ Anthropic API\nclause classification\nnegotiation summaries\nvector embeddings"]
    Web -->|"file upload"| R2["☁️ Cloudflare R2\n.docx storage\nPDF export"]
```

### Why two servers?

| Server | Protocol | Hosting | Why separate? |
|---|---|---|---|
| `apps/web` | HTTP | Vercel | Serverless — request/response, no persistent connections |
| `apps/collab` | WebSocket | Fly.io | Persistent connections required for real-time CRDT sync |

Vercel's serverless functions shut down after each request. WebSocket connections need to stay open for the lifetime of an editing session, so Hocuspocus must run on an always-on server (Fly.io, Railway, or any VPS).

### How a document edit flows

```
User types → Tiptap (browser)
           → Yjs CRDT encodes the change
           → WebSocket → Hocuspocus (apps/collab)
           → Hocuspocus broadcasts to all connected editors
           → Hocuspocus persists Yjs state to PostgreSQL
           → Next.js API routes handle metadata (comments, redlines, contract title)
```

Comments and redlines are **not** sent through the WebSocket. Only cursor positions and raw document text changes travel through Hocuspocus. Comment bodies, visibility flags, and redline status live entirely in PostgreSQL and are fetched via the Next.js API.

---

## Monorepo structure

```
pact/
├── apps/
│   ├── web/          Next.js 15 — frontend + API routes (Vercel)
│   ├── collab/       Hocuspocus — WebSocket CRDT server (Fly.io)
│   └── worker/       pg-boss consumer — async AI pipeline (Railway)
├── packages/
│   ├── db/           Drizzle ORM schema + migrations (shared by all apps)
│   ├── types/        Shared TypeScript types and Zod schemas
│   └── logger/       Pino logger with structured LOG_EVENTS constants
├── .env              Single env file, symlinked into each app (see below)
└── turbo.json        Turborepo pipeline config
```

---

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

---

## Local development setup

This section is written for someone setting up the project for the first time. Each step is spelled out in full.

### Step 1 — Install system dependencies

You need Node.js 20+, pnpm, and PostgreSQL with the pgvector extension.

```bash
# Check your Node version — must be 20 or higher
node --version

# If you need to upgrade, use nvm:
nvm install 20
nvm use 20

# Install pnpm if you don't have it
npm install -g pnpm

# Install PostgreSQL (macOS)
brew install postgresql@16
brew services start postgresql@16

# Install pgvector extension (macOS)
brew install pgvector
```

> **Windows/Linux:** Install PostgreSQL from https://www.postgresql.org/download and pgvector from https://github.com/pgvector/pgvector.

### Step 2 — Clone and install

```bash
git clone <repo-url>
cd pact
pnpm install
```

### Step 3 — Create your `.env` file

Copy the example and fill in values:

```bash
cp .env.example .env
```

Open `.env` and set these four required variables. Everything else is optional for local dev:

```bash
# Your local Postgres connection. Replace 'your_username' with your system username.
# On macOS with Homebrew Postgres, it's typically your macOS username, no password.
DATABASE_URL=postgresql://your_username@localhost:5432/pact
DATABASE_URL_TEST=postgresql://your_username@localhost:5432/pact_test

# Generate a random secret:  openssl rand -base64 32
BETTER_AUTH_SECRET=paste-your-generated-secret-here

# The URL where the Next.js app runs locally
BETTER_AUTH_URL=http://localhost:3000
```

> **Finding your username:** Run `whoami` in your terminal.

> **Postgres password:** Homebrew installs Postgres with your macOS username and no password by default. If you installed Postgres with a password, add it: `postgresql://username:password@localhost:5432/pact`.

### Step 4 — Run first-time setup

This script creates the databases, applies all migrations, and creates the `.env` symlinks:

```bash
pnpm dev:setup
```

What it does (safe to re-run — all steps are idempotent):
1. Creates `pact` and `pact_test` Postgres databases
2. Enables the `pgvector` extension on both
3. Runs all Drizzle migrations
4. Creates `.env` symlinks so each app picks up secrets automatically

### Step 5 — Start everything

```bash
pnpm dev
```

This starts three processes via Turborepo:
- `apps/web` on **http://localhost:3000** (Next.js)
- `apps/collab` on **ws://localhost:1234** (Hocuspocus WebSocket)
- `apps/worker` in watch mode (pg-boss consumer, no port)

Open http://localhost:3000, sign up, and you should have a working app.

### Step 6 — Enable features for your org

Features are gated per organisation via a `features` JSON column. After signing up and creating an org, run this in your Postgres client to unlock everything:

```sql
-- Find your org ID
SELECT id, name FROM organization;

-- Enable all features for your org
UPDATE organization
SET features = '{"editor": true, "comments": true, "redlines": true}'::jsonb
WHERE id = 'paste-your-org-id-here';
```

You can run this with Drizzle Studio:

```bash
pnpm --filter @pact/db db:studio
```

---

## How environment variables work

All secrets live in a single `.env` at the monorepo root. `pnpm dev:setup` creates symlinks so each service picks them up natively:

```
.env                          ← the real file (gitignored)
apps/web/.env.local           → ../../.env  (Next.js loads automatically)
packages/db/.env              → ../../.env  (drizzle-kit loads automatically)
```

In production (Vercel, Railway), set environment variables directly in the platform dashboard — no `.env` file needed.

### All environment variables

| Variable | Required locally | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | Main Postgres connection string |
| `DATABASE_URL_TEST` | ✅ | Test DB (used by integration tests) |
| `BETTER_AUTH_SECRET` | ✅ | Random 32-byte secret for session signing |
| `BETTER_AUTH_URL` | ✅ | App base URL (`http://localhost:3000`) |
| `COLLAB_AUTH_SECRET` | For collab | Shared HMAC secret for web↔collab auth tokens |
| `NEXT_PUBLIC_COLLAB_URL` | For collab | Hocuspocus URL (`ws://localhost:1234` locally, `wss://your-app.fly.dev` in prod) |
| `ANTHROPIC_API_KEY` | For AI features | Claude API key |
| `RESEND_API_KEY` | For email | Transactional email (share links, notifications) |
| `R2_ACCOUNT_ID` | For file storage | Cloudflare R2 account |
| `R2_ACCESS_KEY_ID` | For file storage | R2 credentials |
| `R2_SECRET_ACCESS_KEY` | For file storage | R2 credentials |
| `R2_BUCKET_NAME` | For file storage | R2 bucket name |
| `SENTRY_DSN` | For error tracking | Sentry project DSN |
| `NEXT_PUBLIC_SENTRY_DSN` | For error tracking | Client-side Sentry |
| `AXIOM_TOKEN` | For log aggregation | Axiom ingestion token |
| `AXIOM_DATASET` | For log aggregation | Axiom dataset name |
| `GOOGLE_CLIENT_ID` | For Google OAuth | Google OAuth app ID |
| `GOOGLE_CLIENT_SECRET` | For Google OAuth | Google OAuth app secret |

---

## Development commands

```bash
# Start everything
pnpm dev

# Type checking
pnpm typecheck                            # All packages + apps
pnpm --filter @pact/web typecheck        # Just the web app

# Testing
pnpm --filter @pact/web test:unit        # Unit tests (no DB required, fast)
pnpm --filter @pact/web test:integration # Integration tests (requires DATABASE_URL_TEST)
pnpm --filter @pact/web test:e2e         # Playwright E2E tests

# Database
pnpm db:generate          # Generate a new migration after schema changes
pnpm db:migrate           # Apply pending migrations to DATABASE_URL
pnpm --filter @pact/db db:studio         # Open Drizzle Studio (visual DB browser)
```

---

## Production Deployment (Vercel + Supabase)

### First-time setup

#### 1. Create a Supabase project

Go to [supabase.com](https://supabase.com) and create a new project. Note your database password.

Then enable pgvector in the Supabase SQL Editor:

```sql
CREATE EXTENSION IF NOT EXISTS vector;
```

#### 2. Import repo into Vercel

- Import the repo and set the **Root Directory** to `apps/web`.
- Vercel auto-detects Next.js and uses the `vercel.json` build config.

#### 3. Set Vercel environment variables

Get connection strings from Supabase → Settings → Database → Connection string.

| Variable | Value | Notes |
|---|---|---|
| `DATABASE_URL` | `postgresql://postgres.[ref]:[pw]@aws-0-[region].pooler.supabase.com:6543/postgres` | **Transaction mode pooler** (port 6543). Used by the app at runtime. |
| `BETTER_AUTH_SECRET` | Output of `openssl rand -base64 32` | Must be 32+ bytes. |
| `BETTER_AUTH_URL` | `https://your-domain.vercel.app` | Server-side trusted origins. |
| `NEXT_PUBLIC_AUTH_URL` | `https://your-domain.vercel.app` | Client-side auth base URL. Inlined at build time. |
| `GOOGLE_CLIENT_ID` | From Google Cloud Console | Optional — leave blank to disable Google OAuth. |
| `GOOGLE_CLIENT_SECRET` | From Google Cloud Console | Optional. |
| `COLLAB_AUTH_SECRET` | Output of `openssl rand -base64 32` | Shared HMAC secret — must match the value set on Fly.io. |
| `NEXT_PUBLIC_COLLAB_URL` | `wss://pact-collab.fly.dev` | Collab server WebSocket URL. See [apps/collab → Fly.io](#appscollab--flyio). |
| `NEXT_PUBLIC_SENTRY_DSN` | From Sentry project settings | Optional — leave blank to disable error tracking. |

#### 4. Set GitHub Secrets (for CI)

Repo → Settings → Secrets and variables → Actions → New repository secret.

| Secret | Value | Notes |
|---|---|---|
| `DATABASE_DIRECT_URL` | `postgresql://postgres.[ref]:[pw]@aws-0-[region].pooler.supabase.com:5432/postgres` | **Session mode pooler** (port 5432). Used by CI to run migrations. Direct connection resolves to IPv6 which GitHub Actions doesn't support. |
| `BETTER_AUTH_SECRET` | Same value as Vercel | Needed for E2E tests in CI. |
| `FLY_API_TOKEN` | Output of `fly tokens create deploy -x 999999h` | Used by GitHub Actions to auto-deploy the collab server. See [apps/collab → Fly.io](#appscollab--flyio). |

#### 5. Push to master

Pushing to `master` triggers:
1. CI pipeline (lint → unit tests → **migrate production DB** → E2E tests)
2. Vercel build and deploy

The `Migrate Production DB` job runs `drizzle-kit migrate` against Supabase automatically. No manual migration step needed.

#### 6. Verify

- Visit your Vercel URL and sign up.
- Check Supabase Table Editor — you should see a row in the `user` table.

#### 7. Enable features for your org

After signing up, enable features via the Supabase SQL Editor:

```sql
SELECT id, name FROM organization;

UPDATE organization
SET features = '{"editor": true, "comments": true, "redlines": true, "sharing": true}'::jsonb
WHERE id = 'your-org-id';
```

### Connection string reference

Supabase provides three connection modes:

| Mode | Hostname | Port | Use for |
|---|---|---|---|
| Transaction pooler | `aws-0-[region].pooler.supabase.com` | **6543** | App runtime (`DATABASE_URL` on Vercel) |
| Session pooler | `aws-0-[region].pooler.supabase.com` | **5432** | Migrations in CI (`DATABASE_DIRECT_URL` in GitHub Secrets) |
| Direct | `db.[ref].supabase.co` | **5432** | Local dev only (resolves to IPv6, breaks GitHub Actions) |

**Why session pooler for migrations?** Transaction mode resets session state between queries, breaking advisory locks and `SET` commands that migration tools rely on. Session mode preserves the full session. Direct connections resolve to IPv6 which GitHub Actions runners can't reach.

### Changing your domain

If you add a custom domain or change your Vercel URL:

#### 1. Update Vercel environment variables

| Variable | New value |
|---|---|
| `BETTER_AUTH_URL` | `https://your-new-domain.com` |
| `NEXT_PUBLIC_AUTH_URL` | `https://your-new-domain.com` |

#### 2. Update `allowedOrigins` in code

Edit `apps/web/next.config.ts`:

```ts
serverActions: { allowedOrigins: ["localhost:3000", "your-new-domain.com"] },
```

Commit and push.

#### 3. Redeploy

A redeploy is **required** because `NEXT_PUBLIC_AUTH_URL` is inlined into the JavaScript bundle at build time. Changing it in Vercel without redeploying has no effect.

#### 4. Update Google OAuth (if enabled)

Add the new redirect URI in Google Cloud Console:

```
https://your-new-domain.com/api/auth/callback/google
```

### CI pipeline

GitHub Actions runs on every push to `master`:

| Job | Trigger | What it does |
|---|---|---|
| Lint & Type Check | Every push + PR | ESLint + TypeScript |
| Unit Tests | Every push + PR | Vitest (no DB needed) |
| Migrate Production DB | Push to master only | Runs `drizzle-kit migrate` against Supabase |
| Integration Tests | PRs only | Vitest with local Postgres |
| E2E Tests | Push to master only | Playwright (runs after migration) |
| Deploy collab server | Push to master (collab paths only) | Builds Docker image and deploys to Fly.io |

### apps/collab → Fly.io

The collab server runs on Fly.io as a Docker container. It uses auto-stop/auto-start — the machine shuts down when no WebSocket connections are open and boots in ~1.4 seconds when the next user opens a contract. You only pay for actual compute time.

#### First-time setup

##### 1. Install the Fly CLI and log in

```bash
# macOS
brew install flyctl

# Sign up or log in (opens browser)
fly auth signup   # or: fly auth login
```

##### 2. Create the Fly app

```bash
fly apps create pact-collab
```

You need a credit card on file at https://fly.io/dashboard — it's pay-as-you-go, nothing charges until compute is used. For light testing this costs pennies per month.

##### 3. Generate a shared secret

The web app and collab server authenticate via HMAC-signed tokens. They need the same secret.

```bash
openssl rand -base64 32
```

Save this value — you'll use it in both Fly and Vercel.

##### 4. Set secrets on Fly

```bash
fly secrets set \
  DATABASE_URL="postgresql://postgres.[ref]:[pw]@aws-0-[region].pooler.supabase.com:6543/postgres" \
  COLLAB_AUTH_SECRET="paste-your-generated-secret-here"
```

Use the same `DATABASE_URL` as your Vercel deployment (the Supabase transaction pooler URL).

##### 5. Deploy

From the **repo root** (not `apps/collab/` — the Dockerfile needs workspace context):

```bash
fly deploy
```

This builds the Docker image on Fly's remote builders and deploys it. The first deploy takes ~2 minutes. You'll see output ending with:

```
Visit your newly deployed app at https://pact-collab.fly.dev/
```

##### 6. Verify it works

```bash
# Check the machine is running
fly status --app pact-collab

# Check logs — you should see "Hocuspocus v2.x.x running at: > WebSocket: ws://0.0.0.0:1234"
fly logs --app pact-collab --no-tail
```

##### 7. Connect it to Vercel

Add these environment variables in the Vercel dashboard (project → Settings → Environment Variables):

| Variable | Value |
|---|---|
| `COLLAB_AUTH_SECRET` | The same secret from step 3 |
| `NEXT_PUBLIC_COLLAB_URL` | `wss://pact-collab.fly.dev` |

Then redeploy on Vercel. `NEXT_PUBLIC_COLLAB_URL` is inlined at build time, so a redeploy is required.

##### 8. Set up auto-deploy via GitHub Actions

Future pushes to master that change collab-related files auto-deploy via `.github/workflows/deploy-collab.yml`. To enable this:

```bash
# Generate a deploy token
fly tokens create deploy -x 999999h --app pact-collab
```

Copy the full token (starts with `FlyV1 ...`) and add it as a GitHub secret:

Repo → Settings → Secrets and variables → Actions → New repository secret → Name: `FLY_API_TOKEN`

Now any push to master that changes `apps/collab/`, `packages/db/`, `packages/logger/`, `packages/types/`, or `fly.toml` automatically deploys to Fly.

#### How it works

The `fly.toml` at the repo root configures:

- **`auto_stop_machines = "stop"`** — Fly stops the machine when all WebSocket connections close (no idle users)
- **`auto_start_machines = true`** — Fly Proxy intercepts the next incoming connection, boots the machine (~1.4s), and completes the WebSocket handshake
- **`min_machines_running = 0`** — allows full shutdown when idle (saves money)

The Dockerfile uses esbuild to bundle the entire server into a single CJS file (`dist/server.bundle.cjs`). This eliminates module resolution overhead at runtime, which is why cold start is ~1.4s instead of ~40s.

#### What happens without the collab server?

If `COLLAB_AUTH_SECRET` and `NEXT_PUBLIC_COLLAB_URL` are not set in Vercel, the editor runs in **local-only mode** — a standalone Y.Doc with no real-time sync or persistence. Edits are lost on page refresh. This is the fallback, not the expected state.

#### Redeploying manually

```bash
# From the repo root
fly deploy
```

#### Viewing logs

```bash
# Tail live logs
fly logs --app pact-collab

# Recent logs (no streaming)
fly logs --app pact-collab --no-tail
```

### apps/worker → future

The background worker (`apps/worker`) is not deployed yet. It will handle AI pipeline jobs (clause classification, negotiation summaries, vector embeddings) via pg-boss. Deployment will follow a similar Docker + Fly.io pattern.

---

## Troubleshooting

**`pnpm install` fails with "Unsupported engine"**
Your Node.js version is below 20. Run `nvm install 20 && nvm use 20`, then retry.

**`pnpm dev:setup` fails with "database does not exist" or connection refused**
PostgreSQL isn't running. Run `brew services start postgresql@16` (macOS) and retry.

**`pnpm dev:setup` fails with "extension pgvector does not exist"**
pgvector isn't installed. Run `brew install pgvector`, then retry.

**Editor shows "Connecting…" and never connects (local dev)**
The Hocuspocus collab server (`apps/collab`) isn't running. Make sure `pnpm dev` started all three processes, or run `pnpm --filter @pact/collab dev` in a separate terminal.

**Editor shows "Failed to connect" in production**
The Fly.io collab server isn't reachable. Check: (1) `fly status --app pact-collab` shows machines exist, (2) `NEXT_PUBLIC_COLLAB_URL` is set correctly in Vercel (must be `wss://`, not `ws://`), (3) `COLLAB_AUTH_SECRET` matches between Vercel and Fly. Run `fly logs --app pact-collab --no-tail` to see auth errors.

**Editor loads but edits aren't persisted (lost on refresh)**
You're in local-only mode. This means `COLLAB_AUTH_SECRET` or `NEXT_PUBLIC_COLLAB_URL` is not set in Vercel. Add both env vars and redeploy.

**Fly deploy fails with "pnpm-lock.yaml is not up to date"**
You changed a `package.json` without running `pnpm install` locally. Run `pnpm install`, commit the updated `pnpm-lock.yaml`, and redeploy.

**`BETTER_AUTH_SECRET` error on startup**
You haven't filled in `.env`. Run `openssl rand -base64 32` and paste the output as `BETTER_AUTH_SECRET`.

**Features are enabled but the editor/comments UI doesn't appear**
You need to set the feature flags for your org in the database — see Step 6 above.

---

## Architecture notes

### Auth model
Better-Auth manages sessions, users, and org memberships. The `auth` object in `apps/web/lib/auth.ts` is server-only. Client components use `apps/web/lib/auth-client.ts` which talks to `/api/auth/*` over HTTP.

### Comment visibility
Comment visibility (`internal` | `external` | `group`) is enforced at the SQL layer — the API never returns internal comments to external users, not even as a count. The Yjs document stores only anchor position UUIDs; all comment content lives in Postgres.

### DocxImporter
`.docx` files are parsed via direct OOXML → Tiptap JSON conversion (`apps/web/lib/docx-importer.ts`). No mammoth.js. JSZip extracts the raw XML, regex parsing walks `<w:p>` and `<w:r>` elements, and `buildTiptapContent()` constructs Tiptap JSON nodes directly. Word comments and tracked changes (redlines) are extracted and imported in the same pass.

### AI pipeline
When a redline is resolved, a pg-boss job is enqueued. The worker (`apps/worker`) calls the Claude API to:
1. Classify the clause type
2. Summarise the internal discussion thread
3. Store a `NegotiationRecord` with hashed clause text
4. Generate and store a 1536-dim embedding in pgvector

Future contracts retrieve semantically similar records via approximate nearest-neighbor search to generate traceable suggestions.

### No Redis
pg-boss handles all background job queuing via Postgres. No extra services to run locally or provision in prod.

### TypeScript strictness
`exactOptionalPropertyTypes: true` is enforced across all packages. Never pass `undefined` as an explicit property value — omit the key instead. Use the spread pattern: `...(val !== undefined ? { prop: val } : {})`.
