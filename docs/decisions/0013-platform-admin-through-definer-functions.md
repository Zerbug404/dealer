# 0013 Platform admin works through definer functions, not the service role key

Date: 2026-12-22 · Status: proposed (M6)

## Context

The tenancy rules allowed the Supabase service role key in "platform admin code that writes to `audit_log`". The service role bypasses row-level security on every table. Holding it in the web app means one bug in an admin page, or one leaked environment variable, exposes every business. Admin screens need very little: a list of businesses with counts, one business's members and counts, a status change, and the audit log.

## Decision

- The app never holds the service role key. Admin pages connect as `dealer_app`, like every other page.
- Platform admins are rows in `platform_admins (user_id)`, changed only by migration or by hand in the SQL editor.
- `app.is_platform_admin()` tells the app whether the caller is one, and nothing about anyone else.
- Each admin need is one `security definer` function (`app.admin_businesses`, `app.admin_business_counts`, `app.admin_business`, `app.admin_business_members`, `app.admin_set_business_status`, `app.admin_audit_log`). Each checks that `app.user_id` is a platform admin, returns only the fields its screen shows, and writes `audit_log` in the same transaction when it changes something.
- `platform_admins` and `audit_log` have RLS on and no grants, so the app role can reach them only through those functions.
- The server calls admin functions only for sessions at Supabase assurance level `aal2` (TOTP), checked in `withAdmin`. It then sets `app.two_step` for the transaction, and the functions refuse without it, so code that skips `withAdmin` fails.
- Each admin sets up their authenticator before their `platform_admins` row is added, so a stolen sign-in cannot be the first to enrol one. Check that they have exactly one authenticator, set up by them, before adding the row.
- If an admin loses their phone: remove their `platform_admins` row first, then their authenticator in Supabase Auth. Confirm who they are, have them set up a new one, and only then add the row back.
- Codes are limited to 10 per person in 10 minutes in the app. Someone holding a stolen sign-in could still guess through Supabase's own API, which has its own limit; we accept that for the few admin accounts of the MVP.

## Consequences

- An admin page bug can show at most what the admin functions return: business names, members and counts, never prices, orders or customers.
- An admin with entries in `audit_log` cannot be deleted from Supabase Auth. Remove their `platform_admins` row instead; access ends at once.
- A new admin need means a new function in a migration (with approval), not a new query. That is slower to add, which suits a small, rarely changing admin area.
- `docs/rules/tenancy.md` rule 3 changes: the service role key is used only by background jobs that set `app.business_id` themselves (none yet).
