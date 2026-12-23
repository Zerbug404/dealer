# 0015 Production and development are separate, checked by project id

Date: 2026-12-22 · Status: accepted (founder)

## Context

The live site and development shared one Supabase project, `dealer-dev`. It holds a real shop and orders, so it stays as production. Development gets a new project with made-up data only.

## Decision

- Projects are identified by their Supabase id in `src/lib/supabase-projects.mjs`, never by name.
- **The app checks itself.** `assertIsolated()` runs at build, at dev server start and before the first database connection. Only a Vercel production deployment may use the production project, and it may use no other. Preview, Development, CI and local runs may use only a local database or the development project. An address it does not recognise is refused.
- **Credentials do the real enforcing.** Production logins exist only in Vercel, for the Production environment only. The production `dealer_app` password is replaced after the split, so a copy left in a development file stops working. A check in code can be edited; a missing password cannot.
- `scripts/migrate.mjs` refuses production and unknown projects.
- A Claude Code hook (`.claude/hooks/guard-supabase.mjs`) asks the founder before any Supabase tool changes something, by project id. SQL on the development project is the exception, by the founder's standing permission.
- Every production migration, infrastructure change, credential change and paid plan needs the founder's explicit approval. Production migrations also need a backup that passed its restore test (`docs/backups.md`).

## Consequences

- Vercel must have "Enable access to System Environment Variables" on. Without `VERCEL_ENV` a production build is refused, and the version already live keeps running.
- The development project is `dealer-development` (`qalgqcwdfeiemnztmstd`, Singapore, free plan). It pauses after about a week without use. The local Supabase stack still works for everyday development.
- Moving production to another project (a restore) means changing the id in the code as well as the addresses in Vercel.
- Done on 2026-12-23: production is named `dealer-production`, its `dealer_app` password is replaced, and `DATABASE_URL` is set for Production only. A Vercel release made before that holds the old password, so undo a change by reverting its pull request, not with Instant Rollback to such a release.
