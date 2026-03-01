FROM node:20-alpine AS base
RUN corepack enable pnpm

WORKDIR /app

COPY package.json pnpm-workspace.yaml ./
COPY apps/worker/package.json ./apps/worker/
COPY packages/db/package.json ./packages/db/
COPY packages/logger/package.json ./packages/logger/
COPY packages/types/package.json ./packages/types/
RUN pnpm install --frozen-lockfile

COPY packages/ ./packages/
COPY apps/worker/ ./apps/worker/

RUN pnpm --filter @pact/logger build
RUN pnpm --filter @pact/types build
RUN pnpm --filter @pact/db build
RUN pnpm --filter @pact/worker build

CMD ["node", "apps/worker/dist/index.js"]
