#!/usr/bin/env bash
# Pact dev environment setup
# Run once after cloning: pnpm dev:setup
# Safe to re-run — all steps are idempotent

set -euo pipefail

# ── Colours ───────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'
info()    { echo -e "${CYAN}→${NC} $1"; }
success() { echo -e "${GREEN}✓${NC} $1"; }
warn()    { echo -e "${YELLOW}!${NC} $1"; }
die()     { echo -e "${RED}✗${NC} $1" >&2; exit 1; }

echo ""
echo -e "${CYAN}Pact — dev setup${NC}"
echo "────────────────────────────────"
echo ""

# ── 1. .env ───────────────────────────────────────────────────────────────────
if [ ! -f ".env" ]; then
  info "No .env found — copying .env.example"
  cp .env.example .env

  # Auto-fill DATABASE_URL with the current OS username (Homebrew Postgres default)
  OS_USER=$(whoami)
  # perl -i is portable across macOS and Linux (unlike sed -i '')
  perl -i -pe "s/YOUR_OS_USERNAME/$OS_USER/g" .env
  success ".env created (DATABASE_URL set to postgresql://$OS_USER@localhost:5432/pact)"

  echo ""
  echo "  Required before continuing:"
  echo ""
  echo -e "  ${YELLOW}BETTER_AUTH_SECRET${NC} — run this and paste the output into .env:"
  echo "    openssl rand -base64 32"
  echo ""
  echo -e "  ${YELLOW}BETTER_AUTH_URL${NC} — leave as http://localhost:3000 for local dev"
  echo ""
  echo "  Then re-run: pnpm dev:setup"
  echo ""
  exit 0
fi
success ".env present"

# Guard: BETTER_AUTH_SECRET must be set to something real
AUTH_SECRET=$(grep "^BETTER_AUTH_SECRET=" .env | cut -d= -f2- | tr -d '[:space:]')
if [ -z "$AUTH_SECRET" ] || [ "$AUTH_SECRET" = "your-secret-here-run-openssl-rand-base64-32" ]; then
  echo ""
  die "BETTER_AUTH_SECRET is not set in .env.\n  Run: openssl rand -base64 32\n  Paste the result into .env and re-run: pnpm dev:setup"
fi
success "BETTER_AUTH_SECRET is set"

# ── 2. .env symlinks ──────────────────────────────────────────────────────────
# Next.js auto-loads apps/web/.env.local; drizzle-kit auto-loads packages/db/.env.
# Symlinking both to the root .env means no dotenv workarounds are needed anywhere.
if [ ! -L "apps/web/.env.local" ]; then
  ln -s "../../.env" "apps/web/.env.local"
  success "Linked apps/web/.env.local → root .env"
else
  success "apps/web/.env.local symlink present"
fi

if [ ! -L "packages/db/.env" ]; then
  ln -s "../../.env" "packages/db/.env"
  success "Linked packages/db/.env → root .env"
else
  success "packages/db/.env symlink present"
fi

# ── 3. Node.js version ────────────────────────────────────────────────────────
NODE_MAJOR=$(node --version | sed 's/v//' | cut -d. -f1)
if [ "$NODE_MAJOR" -lt 20 ]; then
  die "Node.js 20+ required (you have $(node --version)).\n  Run: nvm install 20 && nvm use 20"
fi
success "Node.js $(node --version)"

# ── 4. PostgreSQL ─────────────────────────────────────────────────────────────
# Homebrew postgresql@16 is keg-only — use brew --prefix to locate it reliably
# (works on both Apple Silicon /opt/homebrew and Intel /usr/local).
if command -v brew &>/dev/null && ! command -v psql &>/dev/null; then
  PG16_BIN="$(brew --prefix postgresql@16 2>/dev/null)/bin"
  [ -d "$PG16_BIN" ] && export PATH="$PG16_BIN:$PATH"
fi

if ! command -v psql &>/dev/null; then
  die "psql not found.\n  Install PostgreSQL 16:\n    brew install postgresql@16\n  Start it:\n    brew services start postgresql@16\n  Then re-run: pnpm dev:setup"
fi
success "psql found ($(psql --version | head -1))"

# ── 5. Parse DATABASE_URL ─────────────────────────────────────────────────────
DB_URL=$(grep "^DATABASE_URL=" .env | cut -d= -f2-)
DB_URL_TEST=$(grep "^DATABASE_URL_TEST=" .env | cut -d= -f2-)

# Extract database names for createdb (which doesn't accept connection URLs)
DB_NAME=$(echo "$DB_URL" | sed 's|.*://[^/]*/||;s|?.*||' | tr -d '[:space:]')
DB_NAME=${DB_NAME:-pact}
DB_TEST=$(echo "$DB_URL_TEST" | sed 's|.*://[^/]*/||;s|?.*||' | tr -d '[:space:]')
DB_TEST=${DB_TEST:-pact_test}

# ── 6. Create databases ───────────────────────────────────────────────────────
info "Creating databases..."
createdb "$DB_NAME" 2>/dev/null && success "Created: $DB_NAME" || warn "$DB_NAME already exists — skipping"
createdb "$DB_TEST" 2>/dev/null && success "Created: $DB_TEST" || warn "$DB_TEST already exists — skipping"

# ── 7. Enable pgvector ────────────────────────────────────────────────────────
info "Checking pgvector..."
VECTOR_AVAILABLE=$(psql "$DB_URL" -tAc "SELECT count(*) FROM pg_available_extensions WHERE name='vector';" 2>/dev/null || echo "0")
if [ "$VECTOR_AVAILABLE" = "0" ]; then
  die "pgvector extension not installed.\n  Run: brew install pgvector && brew services restart postgresql@16\n  Then re-run: pnpm dev:setup"
fi

psql "$DB_URL"      -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null && success "pgvector on $DB_NAME"
psql "$DB_URL_TEST" -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null && success "pgvector on $DB_TEST"

# ── 8. Install dependencies ───────────────────────────────────────────────────
if [ ! -d "node_modules" ]; then
  info "Installing dependencies..."
  pnpm install
  success "Dependencies installed"
else
  success "node_modules present"
fi

# ── 9. Apply migrations ───────────────────────────────────────────────────────
# Migrations are committed to the repo — just apply them on a fresh clone.
# Run db:generate separately only when the schema changes.
info "Applying migrations to $DB_NAME..."
DATABASE_URL="$DB_URL" pnpm --filter @pact/db db:migrate
success "Migrations applied"

# ── Done ──────────────────────────────────────────────────────────────────────
echo ""
echo -e "${GREEN}Setup complete.${NC} Start developing:"
echo ""
echo "  pnpm dev                                     start Next.js on :3000"
echo "  pnpm --filter @pact/web test:unit            run unit tests"
echo "  pnpm --filter @pact/db db:studio             open Drizzle Studio"
echo ""
