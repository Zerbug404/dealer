# 0010 Rate limits in Postgres

Date: 2026-12-21 · Status: proposed (M3)

## Context

Decisions 0006 and 0009 left request limits for business creation and the store event route to "the first shared rate limiter", planned with guest checkout. Trade access requests in M3 need one too. Vercel runs many short-lived instances, so a limit kept in memory does not hold. A hosted key-value store (for example Redis) would be a new service with its own account, keys and bill.

## Decision

- Limits live in the database we already run: a `rate_limits` table (`key text`, `window_start timestamptz`, `count integer`, primary key on both) with row-level security and no grants to `dealer_app`.
- One security definer function, `app.hit_rate_limit(key text, max_hits integer, window_seconds integer) returns boolean`, does an `insert ... on conflict do update` that adds one to the current window and returns whether the count is still within the limit. It deletes that key's expired windows in the same statement, so the table stays small without a scheduled job.
- Keys name the action and who does it, for example `trade-request:user:{id}`, `trade-request:seller:{id}:buyer:{id}` (checked inside `app.request_trade_access`), `create-business:user:{id}`, `store-event:store:{id}:session:{id}`. Keys never hold IP addresses or other personal data, in line with the analytics rules.
- Each limited action makes this one extra round trip. Limits are fixed windows, which is enough for abuse control. Precise smoothing is not needed.

## Consequences

- No new dependency, account or secret.
- Database load grows by one small write per limited request. If storefront traffic ever makes the event route's limit a hot spot, that one key can move to a hosted store without changing callers (`hitRateLimit(key, max, window)` in `src/lib/rate-limit.ts`).
- Guests on the event route are limited by their session id. A bot that drops cookies is already ignored by the bot filter, and an attacker who mints sessions can only add anonymous counts, never personal data.
