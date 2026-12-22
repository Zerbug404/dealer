# Launch checks

What was checked before launch, when, and how to repeat it (M6 ticket 10).

| Check | Last result |
| --- | --- |
| Known vulnerabilities | 2026-12-22: none (`pnpm audit`). CI fails a pull request on a high or critical one in production packages. |
| Every screen at 360, 768 and 1,440 px | 2026-12-22: 41 addresses, each at three widths, with local sample data. No axe violations (WCAG 2.2 A and AA, heading order), one main heading each, no sideways scrolling. Dialogs and forms in use are covered by the end-to-end tests at 360 and 1,440 px. |
| Restore from a database dump | 2026-12-22: passed on local Postgres 16, steps below. Not yet done with a Supabase backup: the Free plan has none. |

## Restore test

Restores a dump into a separate database and compares the two. Never restore over a database in use.

1. Dump the whole database, not only `public`: user accounts are in Supabase's `auth` schema and `public.users` refers to it. `pg_dump -Fc <source> -f dealer.dump`
2. Create an empty database and restore: `pg_restore --exit-on-error -d <new database> dealer.dump`. The role `dealer_app` must already exist on that server.
3. Compare row counts and contents of every table in `public` and `migrations`, and the definitions of functions, policies and triggers in both.
4. Connect as `dealer_app`: `select count(*) from orders` must give 0 without a business set. With `app.business_id` and `app.user_id` set for a member, it must give that business's orders.

On 2026-12-22 all 22 tables, 60 functions, 49 policies and 31 triggers matched, and step 4 gave 0 and then the 5 orders of the sample business.
