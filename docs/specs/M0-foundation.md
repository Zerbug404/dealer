# M0 Foundation

Weeks 1 to 2 · Status: ready for review

## Goal

A person signs in with Google, creates a business, sees an honest empty workspace, invites a staff member by link, and edits the business details. Underneath, the foundation every later milestone depends on is in place and tested: tenancy, design system, tooling, environments.

Nothing in M0 is a placeholder. The workspace shows only what M0 builds; later items appear as their milestones land.

## User-facing scope

| Area | What works at the end of M0 |
| --- | --- |
| Landing | A minimal page at `/` with the product name, one sentence and "Sign in with Google". Terms and privacy pages with real draft text. |
| Sign-in | Google sign-in through Supabase Auth. First sign-in creates a `users` row. Sign out from the user menu. |
| Create business | Form with business name, store address (slug, suggested from the name, checked for uniqueness and reserved words), WhatsApp number (Sri Lankan and international formats), business type (importer, wholesaler, distributor, manufacturer, retailer, other) and city (a searchable list of Sri Lankan towns; any other place can be typed, decision 0041). Creates the business, the owner membership and the Retail price list. |
| Workspace frame | `brand-900` sidebar with the business name and switcher (lists only businesses the user belongs to), nav items for Overview, Team and Settings only; top bar with user menu. Phone: slide-over menu. |
| Overview (empty) | Greeting, and a setup checklist with only the steps that work in M0: add your logo, invite your team. No stat cards or charts yet. |
| Team | List members with role; owner creates an invite link for a role (owner or staff), copies it or shares it on WhatsApp; link expires in 7 days; accepting signs the person in and adds the membership; owner can remove staff. |
| Settings: business details | Name, legal name, business type, city, address, WhatsApp number, logo upload (PNG, JPG or WebP, up to 5 MB chosen, cropped to a 512 px square in the browser; stored files up to 2 MB), description. |
| Error pages | Designed 404 and error pages. A user opening another business's URL gets the 404 page. |

Email invitations are not in M0; invite links are shared by the owner. Email arrives with order alerts in M4.

## Technical scope

1. **Scaffold:** Next.js (current stable, App Router), TypeScript strict, pnpm, ESLint, Prettier, path aliases, the layout in `CLAUDE.md`.
2. **Design system:** Tailwind theme generated from `docs/design/tokens.md`; Geist Sans and Mono through `next/font`; components: Button, Input, Textarea, Select, Phone input, Checkbox, Switch, Badge, Card, Stat card shell, Dialog, Side panel, Toast, Skeleton, Empty state, Avatar, Dropdown menu, Sidebar navigation, Image uploader. A component catalogue at `/dev/ui`, available only in development builds.
3. **Database:** Supabase local development with the Supabase CLI; Drizzle schema and SQL migrations for `users`, `businesses`, `memberships`, `invitations`, `price_lists` (Retail only), `audit_log`; RLS policies on all of them.
4. **Tenancy:** `withBusiness()` helper, the app database role without bypass rights, `src/test/tenancy.ts` helpers (`createBusiness`, `asMember`, `asGuest`), isolation tests for every M0 table and action.
5. **Auth:** Supabase Auth (Google) with server-side session handling; route protection for `/w/*`; membership and role checks in `withBusiness`.
6. **Storage:** a `logos` bucket with policies limited to the business's members; images served through Next.js image optimisation.
7. **Quality gates:** Vitest (unit and database tests against local Supabase), Playwright (phone 360 x 800 and desktop 1440 x 900 projects); lefthook pre-commit running type check, lint, unit tests and a secret scan (gitleaks).
8. **CI:** GitHub Actions on every pull request: install, type check, lint, unit and database tests, Playwright end-to-end tests, build.
9. **Environments:** Vercel preview per pull request and a staging deployment from `main`, both on the `dealer-dev` Supabase project; production is created in M6.
10. **Observability:** Sentry for server and client errors.
11. **Commands documented in `CLAUDE.md`:** dev, test, test:e2e, db:migrate, db:reset, lint, typecheck.

## Tickets (one pull request each)

1. Scaffold app, tooling, lint, format, CI skeleton.
2. Design tokens into Tailwind theme; fonts; base components with catalogue.
3. Local Supabase, Drizzle setup, `users` and `businesses` migrations with RLS; `withBusiness` and tenancy test helpers.
4. Google sign-in, session handling, route protection, sign out.
5. Create business flow with slug rules and Retail price list.
6. Workspace frame (sidebar, top bar, phone menu) and empty Overview with setup checklist.
7. Settings: business details and logo upload.
8. Team: memberships, invite links, accept flow, remove staff.
9. Landing, terms, privacy, 404 and error pages.
10. Playwright end-to-end tests of the whole M0 flow; Vercel preview and staging; Sentry.

## Acceptance criteria

- A new user signs in with Google and has a business with a store address in under 2 minutes.
- Slugs are unique, lowercase, 3 to 40 characters, and reserved words are refused with a clear message.
- An invite link adds the invited person with the right role; an expired or used link shows a clear message; staff cannot open Team settings actions.
- Isolation tests cover every M0 table and action, and a Playwright test confirms another business's workspace URL returns 404.
- Every M0 screen has empty, loading, error and full states, matches the design rules at 360 px and 1,440 px, and passes an automated accessibility check (axe) with no serious issues.
- CI is green on `main`; the staging URL works with Google sign-in.

## Needed from the founder for M0

- **Google sign-in credentials:** a Google Cloud OAuth client (web) with the Supabase callback URL, added to the `dealer-dev` project. Step-by-step instructions are given when ticket 4 starts.
- **Vercel:** a Vercel account connected to the `dealer` repository (free Hobby plan is enough for development).
- **Sentry:** optional for M0; can be added when staging goes live.
