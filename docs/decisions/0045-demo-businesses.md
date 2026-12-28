# 0045 Demo businesses

Status: built and tested locally, proposed with its pull request. Migration 0034, loading the demos and the release each need their own approval for the live database.

## Context

The founder asked for realistic demo businesses for invited participants, and later for onboarding, training and sales. People must be able to try everything without any effect on the prepared demos, on each other or on real businesses, and nothing may be sent or paid.

## Decision

1. **Prepared masters, one copy per person.** A *master* is a complete example business. Nobody is a member of it, and the database refuses orders and price requests to it. The first time an invited person opens a demo, `app.open_demo` copies it for them. They own only that copy.
2. **A demo is an ordinary business.** It uses the same tables, screens, permissions and calculations. `businesses.demo` marks it (`master` or `copy`) and never changes. Every report number is calculated from stored orders and events.
3. **Dates stay fresh.** Copying moves every date forward by whole days, so the newest activity is recent and nothing is in the future.
4. **Access is a list, not a role.** `demo_access` holds a Google email and an end date. It gives no store, no admin rights and no shared account. When it ends, every copy stops at once: `app.is_member_of`, `app.current_business_id` and the store functions all check it.
5. **No outside effects, enforced below the screens.**
   - The database gives no email addresses for a demo, and the app's email allowance refuses demos as well.
   - A demo's numbers start with 010, which no operator uses. The database refuses any other number on a demo or on its orders. WhatsApp links open a page in DEALER that shows the message.
   - Uploads and downloads of pictures from links are refused. Demo pictures are the app's own files in `public/demo`.
   - DEALER has no online payments or webhooks. A payment in a demo is a note, as everywhere.
6. **Demo and real never trade.** A trigger refuses orders and trade access between them.
7. **Demo orders open only for the demo's person.** Their links do nothing for anyone else, with or without the phone number.
8. **Public view is a switch, off.** A super admin can let everyone look at a master's store. It takes no orders and shows Retail prices only.
9. **Limits.** A copy closes after 14 days. Closed copies are deleted, up to ten at a time, when someone opens a demo or an admin gives access. There are at most 100 copies, about 2 MB each. A person can start again ten times an hour.

## Alternatives

- **One shared demo with a nightly reset:** cheaper to build, but people would see and disturb each other's work, and one person's typed details would reach the next.
- **A separate database or site:** the strongest wall, but a second set of keys, migrations and releases to keep, and a second sign-in. Row-level security already separates businesses.

## Consequences

- New tables a business owns must be added to the copy list in `app.open_demo` if demos should show them.
- A new outside effect (an email, a message, a payment provider) must refuse demos: use `demoKind(slug)` in the app and `app.is_demo(id)` in the database.
- Demo figures are left out of the admin lists and totals.
- What the demos hold is changed in `scripts/demo/` and loaded again (`docs/demo.md`). There is no editor for it.
