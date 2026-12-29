# DEALER

B2B commerce SaaS for Sri Lankan importers, wholesalers and distributors. A business signs in with Google, imports its catalog from Excel, styles a storefront, sets price lists, approves trade buyers, receives orders that are saved before WhatsApp opens, confirms them with a bill, and sees real analytics.

Philosophy: **build small, build properly, upgrade by need.** Build only what the current milestone spec asks for.

## Read before working

- Glossary: @docs/glossary.md
- Tenancy rules: @docs/rules/tenancy.md
- Money and data rules: @docs/rules/money.md
- Module rules: @docs/rules/modules.md
- UI rules: @docs/rules/ui.md
- Current milestone spec: `docs/specs/` (start with the README there)

## Non-negotiables

1. Every business-owned table has `business_id` and row-level security. Workspace code reaches the database only through `withBusiness()`. Every new table or route gets cross-business tests (use the `tenant-isolation-tests` skill).
2. Money is integer cents (`bigint`) plus a currency code. Never floats.
3. Orders and bills copy names and prices at the time they are made. Later edits never change them.
4. Guests and buyers without approved trade access never receive trade prices, not even in page data.
5. No fake UI: every visible button works, every number comes from real data. Anything not built is absent, not disabled.
6. Styles only from design tokens (`design-system` skill). No raw hex values, arbitrary sizes, gradients or emoji in the interface.
7. Modules talk through their public functions only; no module queries another module's tables.
8. Tests first. A change is done when type check, lint, unit and end-to-end tests pass.

## Stack

Next.js (App Router, TypeScript strict) · Supabase (PostgreSQL, Auth with Google, Storage; live: `dealer-production`, `nlbqzianklwhafqoakii`; development: `dealer-development`, `qalgqcwdfeiemnztmstd`; both in Singapore) · Drizzle ORM · Zod · Tailwind CSS + Radix primitives · Recharts · ExcelJS + Papa Parse · React PDF · Resend · Cloudflare Turnstile · Sentry · Vitest + Playwright · Vercel.

## Layout (target)

```
app/(site) (auth) w/[business] s/[store] o/[token] admin api
src/modules/{accounts,catalog,pricing,storefront,orders,billing,analytics,admin,demo}/
  schema.ts queries.ts actions.ts rules.ts *.test.ts
src/ui/  src/lib/  db/migrations/  e2e/  docs/
```

## Commands

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start the development server |
| `pnpm build` | Production build |
| `pnpm lint` | ESLint |
| `pnpm typecheck` | Generate route types, then `tsc --noEmit` |
| `pnpm format` / `pnpm format:check` | Prettier (code only; Markdown is not reformatted) |
| `pnpm check` | Lint, type check, token check and format check, as CI runs them |
| `pnpm db:test:start` / `pnpm db:test:stop` | Start or stop the local test Postgres on port 54329 |
| `pnpm test` | Vitest unit and database tests (resets the local `dealer_test` database first) |
| `node scripts/backup/backup.mjs production` | Back up a hosted project to a private folder on this computer, then prove it with `restore-test.mjs` (`docs/backups.md`). Run by the founder |
| `node scripts/app-password.mjs '<pooler address>'` | Replace the app's database password without showing it (`docs/app-password.md`). Run by the founder |
| `node scripts/demo/load.mjs` | Load the demo businesses with `DATABASE_ADMIN_URL` into a local or development database (`docs/demo.md`). It refuses production |
| `pnpm db:migrate` | Apply `db/migrations/` with `DATABASE_ADMIN_URL`, to a local or development database. It refuses production (decision 0015) |

Database access: the app uses `DATABASE_URL` (role `dealer_app`, no RLS bypass) only through `withBusiness()` in `src/lib/tenancy.ts`. Test helpers are in `src/test/tenancy.ts`. See `docs/decisions/0005-database-roles-and-migrations.md`.

Next.js here is version 16, newer than most training data. Read `AGENTS.md` and the guides in `node_modules/next/dist/docs/` before using a Next.js API you are unsure of.

## How we work

- Process skills: Matt Pocock's Skills (`grill-with-docs`, `to-spec`, `to-tickets`, `implement`, `diagnosing-bugs`). Do not mix in other process frameworks.
- One ticket per pull request, about 400 changed lines or fewer.
- Use the `security-reviewer` agent for changes to auth, RLS policies, server actions, imports or order links; the `design-reviewer` agent for any UI change.
- Every UI pull request includes phone (360 px) and desktop (1,440 px) screenshots.
- Never run commands against production, read `.env` files, or change secrets. Ask before adding dependencies or applying migrations.
- Record significant choices in `docs/decisions/`.
