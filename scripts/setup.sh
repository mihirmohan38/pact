#!/usr/bin/env bash
# Pact dev environment setup
# Run once after cloning: pnpm setup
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
  sed -i '' "s/YOUR_OS_USERNAME/$OS_USER/g" .env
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

# ── 2. Node.js version ────────────────────────────────────────────────────────
NODE_MAJOR=$(node --version | sed 's/v//' | cut -d. -f1)
if [ "$NODE_MAJOR" -lt 20 ]; then
  die "Node.js 20+ required (you have $(node --version)).\n  Run: nvm install 20 && nvm use 20"
fi
success "Node.js $(node --version)"

# ── 3. PostgreSQL ─────────────────────────────────────────────────────────────
# Homebrew postgresql@16 is keg-only — add it to PATH if not already there
PG16_BIN="/opt/homebrew/opt/postgresql@16/bin"
if [ -d "$PG16_BIN" ] && ! command -v psql &>/dev/null; then
  export PATH="$PG16_BIN:$PATH"
fi

if ! command -v psql &>/dev/null; then
  die "psql not found.\n  Install PostgreSQL 16:\n    brew install postgresql@16\n  Add to PATH:\n    echo 'export PATH=\"/opt/homebrew/opt/postgresql@16/bin:\$PATH\"' >> ~/.zshrc && source ~/.zshrc\n  Start it:\n    brew services start postgresql@16"
fi
success "psql found ($(psql --version | head -1))"

# Parse DB names from .env (falls back to pact / pact_test)
DB_NAME=$(grep "^DATABASE_URL=" .env | sed 's|.*://[^/]*/||' | sed 's|?.*||' | tr -d '[:space:]')
DB_NAME=${DB_NAME:-pact}
DB_TEST=$(grep "^DATABASE_URL_TEST=" .env | sed 's|.*://[^/]*/||' | sed 's|?.*||' | tr -d '[:space:]')
DB_TEST=${DB_TEST:-pact_test}

# ── 3. Create databases ───────────────────────────────────────────────────────
info "Creating databases..."
createdb "$DB_NAME"    2>/dev/null && success "Created: $DB_NAME"    || warn "$DB_NAME already exists — skipping"
createdb "$DB_TEST" 2>/dev/null && success "Created: $DB_TEST" || warn "$DB_TEST already exists — skipping"

# ── 4. Enable pgvector ────────────────────────────────────────────────────────
info "Checking pgvector..."
VECTOR_AVAILABLE=$(psql "$DB_NAME" -tAc "SELECT count(*) FROM pg_available_extensions WHERE name='vector';" 2>/dev/null || echo "0")
if [ "$VECTOR_AVAILABLE" = "0" ]; then
  die "pgvector extension not installed.\n  Run: brew install pgvector && brew services restart postgresql@16\n  Then re-run: pnpm dev:setup"
fi

psql "$DB_NAME" -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null && success "pgvector on $DB_NAME"
psql "$DB_TEST" -c "CREATE EXTENSION IF NOT EXISTS vector;" >/dev/null && success "pgvector on $DB_TEST"

# ── 5. Install dependencies ───────────────────────────────────────────────────
if [ ! -d "node_modules" ]; then
  info "Installing dependencies..."
  pnpm install
  success "Dependencies installed"
else
  success "node_modules present"
fi

# ── 6. Generate + apply migrations ────────────────────────────────────────────
# drizzle-kit runs from packages/db/ and looks for .env there, but .env lives
# at the monorepo root — so we extract DATABASE_URL and pass it explicitly.
DB_URL=$(grep "^DATABASE_URL=" .env | cut -d= -f2-)

info "Generating Drizzle migrations..."
DATABASE_URL="$DB_URL" pnpm --filter @pact/db db:generate
success "Migrations generated"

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
