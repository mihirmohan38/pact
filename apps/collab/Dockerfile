FROM node:20-alpine AS base
RUN corepack enable pnpm

WORKDIR /app

# Install dependencies
COPY package.json pnpm-workspace.yaml ./
COPY apps/collab/package.json ./apps/collab/
COPY packages/db/package.json ./packages/db/
COPY packages/logger/package.json ./packages/logger/
COPY packages/types/package.json ./packages/types/
RUN pnpm install --frozen-lockfile

# Copy source
COPY packages/ ./packages/
COPY apps/collab/ ./apps/collab/

# Build
RUN pnpm --filter @pact/logger build
RUN pnpm --filter @pact/types build
RUN pnpm --filter @pact/db build
RUN pnpm --filter @pact/collab build

EXPOSE 1234
CMD ["node", "apps/collab/dist/server.js"]
