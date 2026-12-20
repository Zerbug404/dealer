# 0005 Database roles, migrations and test database

Date: 2026-12-20 · Status: accepted

**Decisions**

1. **Two roles.** Migrations run as the database owner (`DATABASE_ADMIN_URL`). The app connects as `dealer_app` (`DATABASE_URL`), a role with no `BYPASSRLS` that owns no tables. Row-level security is enabled and forced on every table. The migration creates `dealer_app` without a password; giving it one is a deployment step (ticket 10), not a migration.
2. **Plain SQL migrations** in `db/migrations/`, applied in name order by `scripts/migrate.mjs`, which records them in `migrations.applied` (a private schema the app and the Supabase data API cannot reach). Policies, grants and checks are written in SQL, so SQL is the source of truth. Drizzle's `schema.ts` files mirror the tables for typed queries.
3. **Tests run against a plain Postgres**, locally (`pnpm db:test:start`) and as a service in CI, not a full local Supabase stack. The M0 tables use no Supabase-only features, so plain Postgres is faster and needs no Docker on the founder's machine. When a migration first needs Supabase features (Auth triggers, Storage policies), the test setup will add the stubs it needs or switch to `supabase start`.
4. **Sensitive writes go through database functions, not table grants.** `dealer_app` cannot insert businesses, change their status, slug or counters, change emails, or add, change or remove members. Creating a business (ticket 5), managing members (ticket 8) and numbering orders and bills (M4) get dedicated functions that check the role.
5. **Policies require membership.** `app.current_business_id()` returns the business only when the user in the settings is a member of it, so a forged `app.business_id` alone shows nothing. It is a `security definer` function with no arguments, owned by the migration owner, so the memberships policy can use it without recursion. This requires migrations to run as a superuser or a role with `BYPASSRLS`; on Supabase that is `postgres`, which has `BYPASSRLS` ([Supabase docs](https://supabase.com/docs/guides/database/postgres/row-level-security)). The migration stops with an error if its owner does not qualify, and a test checks it.

**Why:** the database stays the last line of defence for tenancy even if application code has a bug, and the tests prove it on every pull request.

**Consequences:** applying a migration to `dealer-dev` is a separate, approved step. The Supabase data API roles (`anon`, `authenticated`) get no access to these tables.
