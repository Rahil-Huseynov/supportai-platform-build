# SupportAI

SupportAI is a pnpm monorepo with a Next.js App Router frontend, a NestJS REST API, Prisma/PostgreSQL, Redis/BullMQ document processing, pgvector retrieval, and authenticated Socket.IO updates.

## Repository structure

```text
apps/
  web/                  Next.js frontend, TanStack Query, auth and workspace views
  api/                  NestJS API, auth, workspace, AI, document and realtime modules
    prisma/
      schema.prisma     PostgreSQL data model
      migrations/       Deployable Prisma SQL migrations
      seed.cjs          Optional initial owner/workspace seed
packages/
  shared/               Shared TypeScript contracts and Zod schemas
docker/
  api.Dockerfile
  web.Dockerfile
docker-compose.yml       Web, API, PostgreSQL/pgvector and Redis services
```

## Implemented

- Email/password registration and login, scrypt password hashes, HTTP-only access/refresh cookies, short-lived HS256 access tokens, and single-use refresh-token rotation persisted as hashes.
- Workspace membership and role checks on workspace-scoped reads and mutations.
- Live workspace dashboard counts, agent creation/listing, conversation creation and messaging, contact creation/listing, handoff creation/resolution, workspace settings, integration listing, and notification listing/read state.
- Socket.IO connections authenticated by the session cookie. Clients must join a workspace room, and membership is checked before room access.
- PDF, DOCX, and UTF-8 TXT uploads (10 MB maximum), private local file storage, BullMQ processing, extraction, chunking, OpenAI embeddings, pgvector HNSW cosine index, and workspace-scoped retrieval.
- Server-side OpenAI chat completion with agent instructions, source metadata/citations, token usage records, and a persisted human handoff when matching knowledge is insufficient.
- A Prisma initial migration that creates pgvector before the vector column and HNSW index. Docker API startup runs `prisma migrate deploy`; this is non-destructive and does not run `migrate dev` in production.
- Frontend authentication, protected workspace views, API-backed dashboard/agents/knowledge/conversations/contacts/handoffs/analytics/integrations/settings, notification controls, upload UI, and loading/error/empty states.

## Known limitations

- This workspace did not have a usable Docker Compose CLI or configured database/Redis services, so the migration was generated and Prisma-validated but not applied to a live database here. Compose startup, live API/database integration, and seed persistence still need verification in an environment with Docker Compose.
- AI and embedding requests require a real `OPENAI_API_KEY`. Without it, those operations fail closed. No API key or external integration was provisioned in this project.
- URL crawling, object-storage providers, billing, API-key administration, team invitations/role-management UI, and password-reset email delivery are not implemented. The current knowledge UI uploads supported files only; password reset explicitly reports that it is unavailable.
- The included Jest tests cover token verification, role policy, and a non-member workspace access denial. There are no full database integration tests or Playwright E2E suite yet.

## Environment variables

Copy `.env.example` to `.env` and set:

- `POSTGRES_PASSWORD` — local Compose database password.
- `JWT_SECRET` and `JWT_REFRESH_SECRET` — independent random secrets, each at least 32 characters.
- `OPENAI_API_KEY` — required only for document embeddings and AI replies.
- `SEED_USER_EMAIL` and `SEED_USER_PASSWORD` — optional initial owner identity; password must be 12–128 characters.
- `NEXT_PUBLIC_API_URL`, `WEB_ORIGIN`, and `POSTGRES_DB` / `POSTGRES_USER` — have local defaults in Compose.
- `DATABASE_URL` — used when running NestJS directly on the host; use `localhost` as the database hostname. Compose constructs its internal URL using the `postgres` service hostname and `POSTGRES_*` values.
- `REDIS_URL` — used for a host-run API. Compose uses `redis://redis:6379` internally.
- `STORAGE_LOCAL_PATH` — local file storage path. Compose mounts a persistent volume at `/data/supportai`; the `STORAGE_ENDPOINT`, `STORAGE_BUCKET`, `STORAGE_ACCESS_KEY`, and `STORAGE_SECRET_KEY` variables are reserved and currently unused.

Never commit `.env` or real credentials.

## Run the full stack with Docker Compose

1. Create the local environment file:

```sh
cp .env.example .env
```

2. Edit `.env` and provide a unique `POSTGRES_PASSWORD`, `JWT_SECRET`, and `JWT_REFRESH_SECRET` (each JWT secret must be at least 32 characters). Add `SEED_USER_EMAIL` and `SEED_USER_PASSWORD` if you want an initial owner account. Add `OPENAI_API_KEY` to enable AI features.

3. Build and start the application:

```sh
docker compose up --build
```

The API waits for healthy PostgreSQL and Redis, applies committed migrations, and then starts on port 4000. The web app is on port 3000. PostgreSQL is available on port 5432 and Redis on port 6379. Persistent volumes retain database, Redis, and uploaded files.

4. If seed credentials were set in `.env`, seed the owner after the services are healthy:

```sh
docker compose exec api pnpm --filter @supportai/api db:seed
```

To check migration state:

```sh
docker compose exec api pnpm --filter @supportai/api db:migrate:status
```

To stop services without deleting persistent data:

```sh
docker compose down
```

## Development and verification commands

```sh
pnpm install --frozen-lockfile
pnpm --filter @supportai/api exec prisma generate --schema prisma/schema.prisma
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

For host-based API development, start PostgreSQL/Redis separately and set `DATABASE_URL` and `REDIS_URL` for host access before `pnpm dev:api`. `pnpm dev` starts the web app.
