FROM node:20-alpine AS base
RUN corepack enable pnpm

WORKDIR /app

# Install dependencies
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/collab/package.json ./apps/collab/
COPY packages/db/package.json ./packages/db/
COPY packages/logger/package.json ./packages/logger/
COPY packages/types/package.json ./packages/types/
RUN pnpm install --frozen-lockfile

# Copy source
COPY packages/ ./packages/
COPY apps/collab/ ./apps/collab/

# Build workspace deps (needed by esbuild to resolve imports)
RUN pnpm --filter @pact/logger build
RUN pnpm --filter @pact/types build
RUN pnpm --filter @pact/db build

# Bundle into a single file — all workspace packages and pure-JS deps
# are inlined. No module resolution at runtime, fastest possible startup.
RUN pnpm --filter @pact/collab run build:bundle

EXPOSE 1234
CMD ["node", "apps/collab/dist/server.bundle.cjs"]
