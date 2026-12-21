# 0009 Storefront read path

Date: 2026-12-21 · Status: accepted

## Context

Workspace reads go through `withBusiness`, whose policies need a signed-in member (`app.current_business_id()` checks the membership). Store pages are read by guests, who have no membership, and must see only active products of active stores. Tenancy rule 2 asks for separate, narrower policies for storefront reads.

## Decision

- A second context, `app.store_id`, set only by `withStore(slug, fn)` in `src/lib/tenancy.ts`. The slug is resolved by a security definer function that returns the id of an **active** business only.
- `app.current_store_id()` (security definer, no arguments) returns that id again only while the business is active, so a suspended store disappears mid-request, and only when no business or user is set, so the store and workspace contexts can never combine.
- Store policies are `select` only, for `dealer_app`: categories that have an active product, **active** products, and the variants of active products. There is no store policy on `businesses`; store pages read `app.store_profile()`, which returns public fields and only the storefront part of the settings, so counters, the legal name and private settings never reach a guest.
- `withStore` runs `fn` in a read-only transaction (`set transaction read only`) and never sets `app.business_id` or `app.user_id`.
- Analytics events are written only by `recordStoreEvent(slug, event)`, which calls the definer function `app.record_store_event()`. It checks the store and product and picks the id and time itself; the app role has no insert, update or delete grant on `analytics_events`.
- The storefront module never reads price lists until M3 adds a buyer-aware price resolver.

## Consequences

- One connection role, two narrow paths; every store query gets cross-store tests (store A's context sees nothing of store B, hidden products, or suspended stores).
- Analytics volume is not limited by the database. A per-visitor limit held in memory would not hold across Vercel's serverless instances, so the event route (`/s/{slug}/events`) gets its limit from the first shared rate limiter with guest checkout (M3, see decision 0006). Until then it accepts only same-origin JSON beacons of at most 512 bytes, drops bots and prefetches, and counts a visit once per 30-minute session.
- Caching keys must include the store id, since the same code serves every store.
