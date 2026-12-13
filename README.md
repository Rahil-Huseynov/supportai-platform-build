# SupportAI

SupportAI is a pnpm workspace repository with a Next.js frontend (`apps/web`), a NestJS API (`apps/api`), and shared Zod contracts (`packages/shared`). PostgreSQL is modeled with Prisma, and Docker Compose defines the web, API, PostgreSQL/pgvector, and Redis services.

## Current implementation status

The repository now contains the workspace layout, the existing SupportAI interface in `apps/web`, a credentialed REST client and TanStack Query provider, shared request schemas, a NestJS bootstrap with validation/CORS/Swagger and a health endpoint, the relational Prisma schema, and Dockerfiles/Compose configuration.

The UI still contains preview/sample records. Registration and login, authenticated workspace CRUD, tenant-authorized API operations, document upload and processing, BullMQ workers, Socket.IO event flows, OpenAI-backed RAG, billing, analytics, and automated tests are not implemented yet. They are deliberately not represented as working features.

No database integration or project secrets are configured. No database migration, Prisma client generation, seed, or integration setup was run. The API cannot start its Prisma connection until a valid `DATABASE_URL` is provided and the Prisma client is generated. `apps/api/prisma/pgvector.sql` is a SQL migration fragment and must be applied only after the base Prisma tables exist.

## Workspace commands

- `pnpm dev` — start the Next.js frontend on port 3000.
- `pnpm --filter @supportai/api start:dev` — start the NestJS API on port 4000 after installing dependencies, generating Prisma Client, and configuring PostgreSQL.
- `pnpm --filter @supportai/api exec prisma generate --schema prisma/schema.prisma` — generate the Prisma client when authorized.
- `docker compose up --build` — build and run the local stack after supplying the required database credentials in a local, untracked environment file.

See `.env.example` for the variable names expected by the full stack. Never commit real credentials.
