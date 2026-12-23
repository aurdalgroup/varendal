# Production Multi-World Server Image (Portable across Railway & Hetzner Cloud VMs)
# Build context: repository root

FROM node:22-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@12.18.0 --activate
WORKDIR /app

# 1. Install workspace dependencies (cached layer)
FROM base AS deps
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/content-schema/package.json ./packages/content-schema/
COPY packages/db/package.json ./packages/db/
COPY packages/shared/package.json ./packages/shared/
COPY packages/protocol/package.json ./packages/protocol/
COPY apps/world-server/package.json ./apps/world-server/
RUN pnpm install --filter @varendal/world-server... --no-frozen-lockfile

# 2. Lean runtime image (direct Node PID 1 so SIGTERM triggers graceful player drain immediately!)
FROM base AS runner
ENV NODE_ENV=production
ENV PORT=3001
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY --from=deps /app/packages ./packages
COPY --from=deps /app/apps/world-server/node_modules ./apps/world-server/node_modules

COPY package.json pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/content-schema ./packages/content-schema
COPY packages/db ./packages/db
COPY packages/shared ./packages/shared
COPY packages/protocol ./packages/protocol
COPY apps/world-server ./apps/world-server
COPY content ./content

EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/health || exit 1

CMD ["node", "--import", "./apps/world-server/node_modules/tsx/dist/preflight.cjs", "--import", "./apps/world-server/node_modules/tsx/dist/loader.mjs", "apps/world-server/src/index.ts"]
