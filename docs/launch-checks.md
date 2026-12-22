# Launch checks

What was checked before launch, when, and how to repeat it (M6 ticket 10).

| Check | Last result |
| --- | --- |
| Known vulnerabilities | 2026-12-22: none (`pnpm audit`). CI fails a pull request on a high or critical one in production packages. |
| Every screen at 360, 768 and 1,440 px | 2026-12-22: 41 addresses, each at three widths, with local sample data. No axe violations (WCAG 2.2 A and AA, heading order), one main heading each, no sideways scrolling. Dialogs and forms in use are covered by the end-to-end tests at 360 and 1,440 px. |
| Security review | 2026-12-22: the whole codebase was reviewed. No high-severity findings, no cross-business access and no trade prices shown to guests. Its medium and low findings are fixed in pull requests 121 and 123. Still to check by hand in the hosted Supabase project: email and password sign-up is off, and only the live callback address is allowed. |
| Store speed on a phone | 2026-12-22: Lighthouse on a local production build with slowed network and processor, 3 runs each (2 for the product page). Largest content shown after 2.4 s (home), 1.7 to 2.0 s (product list) and 1.6 s (product page); the target is 2.5 s. No layout shift. The home page is close to the limit, so measure the live site with real photos and banners. |
| Search with 5,000 products | 2026-12-22: a local production build and a business with 5,000 products. The whole page arrived in about 0.1 s for the store's product list and search, and for the workspace's list, search and brand filter (3 requests each; 0.5 s for the first one after a start). The target is 1 s. The live site adds the network and Supabase's own speed. |
| Restore from a database dump | 2026-12-22: passed on local Postgres 16, steps below. Not yet done with a Supabase backup: the Free plan has none. |

## Restore test

Restores a dump into a separate database and compares the two. Never restore over a database in use.

1. Dump the whole database, not only `public`: user accounts are in Supabase's `auth` schema and `public.users` refers to it. `pg_dump -Fc <source> -f dealer.dump`
2. Create an empty database and restore: `pg_restore --exit-on-error -d <new database> dealer.dump`. The role `dealer_app` must already exist on that server.
3. Compare row counts and contents of every table in `public` and `migrations`, and the definitions of functions, policies and triggers in both.
4. Connect as `dealer_app`: `select count(*) from orders` must give 0 without a business set. With `app.business_id` and `app.user_id` set for a member, it must give that business's orders.

On 2026-12-22 all 22 tables, 60 functions, 49 policies and 31 triggers matched, and step 4 gave 0 and then the 5 orders of the sample business.
