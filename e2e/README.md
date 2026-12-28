# End-to-end tests

Playwright drives the real app against a local Supabase stack started with the Supabase CLI. Test users are created with the local admin key and signed in with a password, so the app needs no test-only sign-in. The tests refuse to run unless the Supabase URL is local.

CI runs them on every pull request (the `e2e` job in `.github/workflows/ci.yml`). To run them on your own computer you need Docker and the [Supabase CLI](https://supabase.com/docs/guides/local-development/cli/getting-started):

```bash
supabase start                      # uses supabase/config.jsonc
supabase status -o env              # shows the local URL and keys

export DATABASE_ADMIN_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres
pnpm db:migrate
psql "$DATABASE_ADMIN_URL" -c "alter role dealer_app login password 'dealer_app'"

export DATABASE_URL=postgresql://dealer_app:dealer_app@127.0.0.1:54322/postgres
export NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321
export NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<publishable key from supabase status>
export E2E_SUPABASE_SECRET_KEY=<secret key from supabase status>
export NEXT_PUBLIC_SITE_URL=http://127.0.0.1:3100
export NEXT_PUBLIC_CONTACT_WHATSAPP=+94000000000

pnpm e2e
supabase stop
```

These values belong to the throwaway local stack only. Never set them to development or production values.
