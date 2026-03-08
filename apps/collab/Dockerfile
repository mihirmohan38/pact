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

# Copy source (tsx runs TypeScript directly — no tsc build step needed)
COPY packages/ ./packages/
COPY apps/collab/ ./apps/collab/

EXPOSE 1234
CMD ["pnpm", "--filter", "@pact/collab", "exec", "tsx", "src/server.ts"]
