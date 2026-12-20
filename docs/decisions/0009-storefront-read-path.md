# 0009 Storefront read path

Date: 2026-12-21 · Status: accepted

## Context

Workspace reads go through `withBusiness`, whose policies need a signed-in member (`app.current_business_id()` checks the membership). Store pages are read by guests, who have no membership, and must see only active products of active stores. Tenancy rule 2 asks for separate, narrower policies for storefront reads.

## Decision

- A second context, `app.store_id`, set only by `withStore(slug, fn)` in `src/lib/tenancy.ts`. The slug is resolved by a security definer function that returns the id of an **active** business only.
- `app.current_store_id()` (security definer, no arguments) returns that id again only while the business is active, so a suspended store disappears mid-session.
- Store policies are `select` only, for `dealer_app`: the store's business row, its categories, its **active** products and the variants of active products. No insert, update or delete policy uses the store context, except an insert-only policy on `analytics_events` for the current store.
- `withStore` runs `fn` in a read-only transaction (`set transaction read only`) and never sets `app.business_id` or `app.user_id`, so workspace policies match nothing inside it, and store policies match nothing inside `withBusiness`.
- The storefront module never selects internal columns (counters, legal name) and never reads price lists until M3 adds a buyer-aware price resolver.

## Consequences

- One connection role, two narrow paths; every store query gets cross-store tests (store A's context sees nothing of store B, hidden products, or suspended stores).
- Analytics writes go through the same path; the event route still validates kind and product id inside the store.
- Caching keys must include the store id, since the same code serves every store.
