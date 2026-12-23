# M6 Admin and launch checks

Weeks 11 to 12 · Status: built on 2026-12-22, not yet accepted

## Goal

DEALER staff can find any business, suspend it and restore it, with every action in an audit log and two-step sign-in for staff. Sellers get a notification bell, a workspace search, new-order emails, store links at `dealer.lk/{store}`, and the data-protection tools the privacy policy promises. Then the launch checks: security, speed, accessibility, backups and alerts.

M6 ends with the acceptance check from the MVP plan: **every acceptance criterion passes and the first businesses take real orders.**

## User-facing scope

| Area | What works at the end of M6 |
| --- | --- |
| Suspended business (workspace) | Members of a suspended business see one page, "This business is suspended", with DEALER's contact address once it is set. Nothing else in the workspace opens and no action runs. Its store already shows the neutral "not available" page. Order links keep working for buyers. Its members get no trade prices from other stores while it is suspended (already the case); sellers still see it in their customer lists, so nothing vanishes without a reason. |
| Platform admin sign-in | `/admin` is for platform admins only; everyone else gets the normal 404 page. A signed-in person sets up an authenticator app at `/account/two-step` (scan a code, enter the 6 digits), and is added as an admin after that. Every later session asks for a code before `/admin` opens. |
| Businesses (admin) | `/admin`: search by name, store address or owner email; tabs Active, Suspended, All with counts; table with name, store address, owner, created date, products, orders in the last 30 days, status. |
| Business detail (admin) | `/admin/businesses/{id}`: details, owner and staff (name, email, role), counts (products, orders, bills), last order date, store link, status with "Suspend business" or "Restore business". Both ask for a reason (required, up to 500 characters) and confirm. No other business data (no prices, orders or customers). |
| Audit log (admin) | `/admin/audit`: every admin action, newest first: time, admin, action, business, reason. Filter by business. Read-only. |
| Admin access (super admins) | `/admin/access`: every change to who is an admin, newest first: time, person, change, who made it, reason. Read-only. Restricted admins get the 404 page and no link. |
| Notification bell (workspace) | In the top bar, with a count: pending orders, trade access requests (owners) and unpaid bills, each linking to its filtered page. Empty: "Nothing needs you right now". Counts come from the same functions as the Overview's needs action strip. |
| Search (workspace) | In the top bar (`/` or Ctrl+K opens it): products by name or SKU, orders by number or customer name or phone, and customers by name. Up to 5 of each, grouped, keyboard navigable; Enter opens the result. |
| New-order email (workspace) | When an order is submitted, the business's members get an email: store, order number, customer name, item count, total, and a link to the order. Owners turn it off or on in Settings (on by default). No email is sent when email is not configured. Daily limits, counted per recipient, keep the emails inside Resend's free plan (100 a day for the whole platform): 50 for one store and 95 in all. Past a limit only the email is skipped; the order is in the list and the bell as always. |
| Store address | Stores open at `dealer.lk/{store}` (and every store page below it). `/s/{store}` links keep working and redirect there. New shared links, order messages and bills use the short address. |
| Data protection (workspace, owners) | Customers gains "Export customers" (CSV: name, shop, type, WhatsApp number, latest delivery address, price list, orders, first and last order date, for guests, buying businesses and trade buyers) and a Guests tab. Order panel and Customers gain "Delete customer details" for a guest: after confirming, the name, phone, shop and address on that customer's orders and bills in this business become "Deleted customer". Totals, numbers and lines stay. |

Staff see the bell (without trade requests), search and the suspended page. Only owners export customers, delete customer details or change email alerts.

## Rules

- **Suspension is enforced in the database and in `withBusiness`.** `app.current_business_id()` returns a business only while it is active, so no policy lets a suspended business's rows through, and `withBusiness` finds no membership and throws `NotFoundError` before running anything. The suspended page does not go through `withBusiness`: the workspace layout reads the person's own businesses and their status from the existing `app.my_businesses()`, and shows the page when theirs is suspended. A non-member still gets the 404. Suspending never deletes or changes the business's data. Restoring brings everything back as it was.
- **Platform admins are a list in the database**, `platform_admins (user_id)`, changed only by a migration or by hand in the SQL editor, never from the app. There is no "make admin" screen.
- **Admin reads and writes go through definer functions** that check the caller is a platform admin (decision 0013). The app keeps connecting as `dealer_app`. There is no service role key in the app. Each function returns only the fields the admin screens show.
- **Two-step sign-in is required for every admin page and function call.** The server checks the session's assurance level is `aal2` (Supabase MFA, TOTP) before calling any admin function. Without it, `/admin` shows the code screen.
- **Every admin action writes `audit_log` in the same transaction** (actor, business, action, reason, time). Audit rows are insert-only: no update or delete for any role the app uses.
- **Deleting customer details** replaces the personal fields on orders and bill snapshots of one business for one guest (matched by WhatsApp number) with "Deleted customer" and empty fields. The functions take the business from `app.current_business_id()`, never from a parameter, and refuse anyone who is not its owner (`app.is_current_owner()`). Each table is changed by its own module: `app.delete_guest_order_details(phone)` (orders) and `app.delete_guest_bill_details(phone)` (billing), called in one transaction. It also clears the buyer's note and the link to their account, and writes `order_activity` (`customer_deleted`). Notes, reasons and payment references the team wrote stay, and the confirmation says so. Order lines, totals, numbers and payments never change. Trade buyers are businesses and are not deleted this way.
- **Emails carry no prices beyond the order total** and no internal notes. They are sent after the order is saved, never before, and a failed email never fails the order.
- **Store addresses:** `/{slug}` is served only for slugs that are not reserved (`src/lib/reserved-slugs.ts`, the same list as in the database). Every top-level app route is reserved, so a store can never hide a page.

## Technical scope

1. **Migration 0020, suspension (needs approval for `dealer-dev`):** `app.current_business_id()` joins `businesses` and returns null unless `status = 'active'`; isolation tests that a suspended business's members read and change nothing.
2. **Migration 0021, platform admin (needs approval):**
   - `platform_admins (user_id primary key references users, added_at)`: RLS on, no grants (a tenancy exception like `rate_limits`, recorded in `docs/rules/tenancy.md`).
   - `audit_log (id, actor_user_id, business_id not null, action, reason, occurred_at)`, index `(business_id, occurred_at desc)` and `(occurred_at desc)`; RLS on, no grants; written and read only by the functions below.
   - `app.is_platform_admin()`, which answers only about the caller, and the definer functions `app.admin_businesses(search, status, limit, offset)`, `app.admin_business_counts(search)`, `app.admin_business(id)`, `app.admin_business_members(id)`, `app.admin_set_business_status(id, status, reason)` and `app.admin_audit_log(business, limit, offset)`, each refusing a caller who is not a platform admin with two-step sign-in.
3. **Module `admin`** (`queries.ts`, `actions.ts`, `rules.ts`): calls only the definer functions, through a `withAdmin(userId, fn)` helper in `src/lib/tenancy.ts` that checks `aal2` and sets `app.user_id`.
4. **MFA:** Supabase Auth TOTP (`supabase.auth.mfa` enroll, challenge, verify), already in the Supabase client; no new dependency.
5. **Migration 0022, data protection and email setting (needs approval):** `app.delete_guest_order_details(phone)` and `app.delete_guest_bill_details(phone)` (owners of the current business only), with tests that an owner of A using a phone number on B's orders changes nothing of B's, and that staff are refused, `order_activity.kind` gains `customer_deleted`, a customers export function for guests and trade buyers.
6. **Email, with migration 0023 (needs approval):** `app.new_order_email(token)`, which gives the server the recipients of one just-placed order; the Resend HTTP API called with `fetch` (no new dependency), from `src/lib/email.ts`, after the order is saved, using `after()`. Settings: `businesses.settings.notifications.orderEmail`. Environment: `RESEND_API_KEY`, `EMAIL_DOMAIN` (`notify.dealer.lk`); without them nothing is sent. Design, senders and DNS: `docs/email.md`.
7. **Store address:** `proxy.ts` rewrites `/{slug}/...` to `/s/{slug}/...` for slugs that are not reserved, `/s/{slug}/...` redirects with 308, and links are built by one `storePath(slug)` helper.
8. **Launch checks** (no new screens): `pnpm audit --prod` in CI failing on high severity; a full security review of the codebase with the `security-reviewer` agent; Lighthouse on the storefront home, product list and product page at phone size; axe and screenshots of every screen at 360, 768 and 1,440 px; a backup restore test into a separate local database; Sentry; uptime alerts; README check (a new developer runs the project locally in 30 minutes).

## Tickets (one pull request each)

1. Migration 0020 and the suspended workspace page, with isolation tests.
2. Migration 0021 (platform admins, audit log, admin functions) and the `admin` module, with tests that a non-admin and a non-`aal2` session are refused.
3. Admin two-step sign-in: set up and code screens.
4. Admin screens: businesses list, business detail with suspend and restore, audit log.
5. Notification bell.
6. Workspace search.
7. Migration 0022 and data protection: customers export, delete customer details.
8. New-order email and its setting.
9. Store address `dealer.lk/{store}` with redirects and link updates.
10. Launch checks: dependency audit in CI, security review fixes, speed, accessibility and 768 px pass, README check.
11. End-to-end flow at 360 px and 1,440 px: an admin with a code suspends a business (its workspace and store close, its order links still open, the audit log shows it), then restores it.
12. Migration 0026 (needs approval) and the trade request email: `app.trade_request_email(store_slug, buyer_id)` gives the server the owners of a store the caller just asked for trade prices. It names the business that asks, not its message, and links to Trade requests. It goes to at most five owners. One email per request; at most 5 a day from one person, 15 recipients a day for one store and 30 in all, inside the daily limits above. Owners turn it off or on in Settings (`businesses.settings.tradeNotifications.requestEmail`, on by default).
13. Founder protection (added 2026-12-22, decision 0014): migration 0025 with admin levels, a protected founder and a log of admin access; the code is asked for again after 12 hours; super admins see the access log.

## Acceptance criteria

- Platform staff can find, suspend and restore any business; a suspended store shows a neutral unavailable page; every admin action is in the audit log (from the MVP plan).
- A non-admin gets a 404 for every admin page, an admin without a code this session gets the code screen, and both are refused by every admin function (tests).
- While suspended, a business's members can read or change none of its rows (database tests), and its buyers' order links still open.
- Deleting a customer's details leaves every order and bill total, number and line unchanged (database test).
- Storefront meets Google's "good" Core Web Vitals on a phone profile (content within 2.5 s, layout shift under 0.1); every screen passes axe at 360, 768 and 1,440 px with no sideways scrolling on phones.
- No high-severity issues in the dependency audit or the security review.
- One restore tested from a database dump into a separate local database, and again from a Supabase backup once the plan has them; error and uptime alerts working.

## Open before M6 is accepted

Migrations 0020 to 0027 are applied to production (`dealer-production`, named `dealer-dev` until 2026-12-23). The founder is the first platform admin and has checked the admin pages on the live site (2026-12-22). Still open:

- The founder's live test of the whole MVP, on a separate test business.
- Compared with the MVP plan and build specification on 2026-12-22. Added since: phone bottom bars, a daily email limit, error alerts, a privacy policy and terms that cover orders, a secret scan in the tests, trade request emails (migration 0026), and a purchase history for people who order without a business (migration 0027). Still different:
  - Interface text is in the components, not in translation files. The app is English only at launch; moving the text is a job of its own when a second language is planned.
  - Someone with an active business cannot place an order for themselves; it is placed for the business.
  - Importing 3,000 rows with picture links: the target is 5 minutes. The rows save quickly (the end-to-end tests cover 2,000). Pictures download twelve at a time: 3,000 need about 4 minutes in a local measurement with simulated supplier sites, against 7 before in the same measurement. Not yet timed on the live server, which may be slower.
- New-order and trade request emails: built, but nothing is sent until the Resend account below exists.
- Error alerts (Sentry): built (decision 0016), but nothing is sent until the DSN below exists. Uptime alerts: need the monitor below.
- The second restore test, from a Supabase backup, once the plan has backups. The restore test from the founder's own production backup has passed (`docs/backups.md`).
- Known limits from the security review of 2026-12-22 (nothing critical or high). Each needs a migration:
  - A buyer who sends an order again after a lost reply can create a second order. Checkout warns them; the server does not yet recognise the repeat.
  - There is no storage limit per business, and photos of deleted products stay at their old address.

## Needed from the founder for M6

- Email: a Resend account, the `notify.dealer.lk` sending domain verified in its DNS settings, and `RESEND_API_KEY` and `EMAIL_DOMAIN` added in Vercel (steps in `docs/email.md`).
- Errors: a Sentry project and its DSN in Vercel (deferred since M0).
- Backups: the Supabase Free plan has no automatic backups. Pro includes daily backups kept for 7 days; point-in-time recovery is a paid add-on (about USD 100 a month). The MVP plan asks for point-in-time recovery. Recommended: move to Pro before the first real business, and add point-in-time recovery when order volume makes losing a day unacceptable. This is the founder's call.
- Uptime: an uptime monitor for `www.dealer.lk` (for example the free tier of a monitoring service) with alerts to you.
- Choosing and onboarding the first businesses.
