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

# Build (pre-compile so startup is fast)
RUN pnpm --filter @pact/logger build
RUN pnpm --filter @pact/types build
RUN pnpm --filter @pact/db build
RUN pnpm --filter @pact/collab build

EXPOSE 1234
# Use tsx to run pre-compiled JS — handles ESM module resolution
# that plain `node` can't (extensionless imports from workspace packages).
# Since code is already compiled, tsx adds ~0 overhead vs raw node.
CMD ["pnpm", "--filter", "@pact/collab", "exec", "tsx", "dist/server.js"]
