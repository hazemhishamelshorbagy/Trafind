---
name: db-migration
description: Trafind's Prisma 7 schema-change workflow - editing schema.prisma, creating and reviewing migrations, regenerating the committed client, and updating repositories. Use for any change to packages/database/prisma or the database models. Not the prisma-8 skill, which targets Prisma 8.
---

# Changing the Trafind database schema

The project uses **Prisma 7.10** with `packages/database/prisma/schema.prisma`,
the `prisma-client` generator, and the `@prisma/adapter-pg` driver adapter.
The `prisma-8` skill folders under `packages/database/.agents|.claude|.cursor|.devin`
are for Prisma 8 (`contract.prisma`) and **do not apply**. Ignore them.

## Layout

- Schema: `packages/database/prisma/schema.prisma`
- CLI config: `packages/database/prisma.config.ts`, which reads `DATABASE_URL`
  from `packages/database/.env`
- Migrations: `packages/database/prisma/migrations/<timestamp>_<snake_name>/migration.sql`
- Generated client (committed): `packages/database/src/generated/prisma/`
- Repositories: `packages/database/src/repositories/*.repository.ts`, exported
  through `packages/database/src/index.ts`

## Workflow

1. **Edit `schema.prisma`.** Follow existing conventions:
   - `@@map("snake_case_plural")` for table names
   - money and prices as `Decimal @db.Decimal(30, 12)`, rates as
     `Decimal @db.Decimal(10, 8)`
   - timestamps as `DateTime @db.Timestamptz(3)` (the client forces UTC)
   - a `@@unique` on natural keys for idempotent writes, for example
     `(symbol, marketType, interval, openTime)`
   - indexes that match the real query order, with `sort: Desc` on time
     columns read latest-first
2. **Create the migration** against a development database only:
   `pnpm --filter @trafind/database exec prisma migrate dev --name <snake_name>`.
   Never run `migrate dev` or `migrate reset` against a shared or production
   database. Ask first if unsure which database `DATABASE_URL` points to.
3. **Review the generated SQL.** Check for:
   - dropped columns or tables (data loss)
   - `NOT NULL` added without a default on tables that already have rows
   - enum value removals or renames
   - large-table rewrites or index builds on `candles`, which is the big table
   If existing rows need values, edit `migration.sql` to backfill before adding
   constraints. That is how `add_market_types_to_candles_and_backtests`
   defaulted old rows to `SPOT`.
4. **Regenerate the client:** `pnpm --filter @trafind/database generate`.
   Commit the changes under `src/generated/prisma/` together with the schema
   and migration. They must never drift apart.
5. **Update repositories and exports.** Convert `Decimal` to `number` only at
   the boundary where the existing repositories already do so.
6. **Rebuild dependents:** `pnpm --filter @trafind/database build`, then the
   worker and API builds. Fix type errors there rather than casting.
7. **Run the checks** in the `run-tests` skill. Paper-trading persistence tests
   stub Prisma delegates, so update their stubs when model fields change.

## Deploying migrations

Use `pnpm --filter @trafind/database exec prisma migrate deploy`. It applies
pending migrations without generating new ones. Back up the database first.
Stop the worker during migrations that touch `paper_accounts` or
`paper_trades`, so that no candle commit runs halfway through a migration.

## Don'ts

- Don't edit a migration that has already been applied anywhere. Add a new one.
- Don't hand-edit files in `src/generated/prisma/`.
- Don't print or commit `DATABASE_URL`.
