---
name: tenant-isolation-tests
description: Write cross-business isolation tests for a new or changed table, server action, query or route in DEALER. Use whenever a migration adds a table or a change adds an action, query or route that reads or writes business data.
---

# Tenant isolation tests

Rules being tested: `docs/rules/tenancy.md`.

## For every new table

Add to `src/modules/<module>/<table>.isolation.test.ts` (Vitest, real local database):

1. Create business A and business B with one member each, and one row in the table for each business.
2. Inside `withBusiness(A, userA)`: selecting all rows returns only A's row; selecting B's row by id returns nothing; updating or deleting B's row affects 0 rows; inserting a row with `business_id = B` fails.
3. Without `app.business_id` set, the app role sees no rows.
4. If the table has storefront read policies, a public read returns only active rows of active stores and none of their private columns.

## For every server action

1. As a member of A, call the action with ids that belong to B. Expect a not-found error and no change in B's data.
2. As staff of A, call owner-only actions. Expect a permission error.
3. As a signed-out user, expect an authentication error.

## For every route or page

Playwright: signed in as A's member, open B's workspace URL and B's resource URLs directly. Expect a 404 page, never B's data.

## Pricing and order links

- A guest and a buyer without access never receive trade prices: assert on the page's serialised data, not only the visible text.
- An order link with a wrong or truncated token returns 404. An order link never shows internal notes.

Use the shared helpers in `src/test/tenancy.ts` (`createBusiness`, `asMember`, `asGuest`) once they exist; create them in M0 if they do not.
