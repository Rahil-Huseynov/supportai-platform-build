FROM node:24-alpine AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN apk add --no-cache openssl libc6-compat \
  && corepack enable \
  && corepack prepare pnpm@12.3.4 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS builder
COPY . .
RUN pnpm --filter @supportai/api exec prisma generate --schema prisma/schema.prisma \
  && pnpm --filter @supportai/api build

FROM builder AS deployment
RUN pnpm --filter @supportai/api deploy --prod /deploy/api

FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=builder /deploy/api ./
RUN mkdir -p /data/supportai \
  && chown -R node:node /app /data/supportai
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
