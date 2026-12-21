# 0010 Rate limits in Postgres

Date: 2026-12-21 · Status: accepted (M3 ticket 6, migration 0013)

## Context

Decisions 0006 and 0009 left request limits for business creation and the store event route to "the first shared rate limiter", planned with guest checkout. Trade access requests in M3 need one too. Vercel runs many short-lived instances, so a limit kept in memory does not hold. A hosted key-value store (for example Redis) would be a new service with its own account, keys and bill.

## Decision

- Limits live in the database we already run: a `rate_limits` table (`key text`, `window_start timestamptz`, `count integer`, primary key on both, index on `window_start`) with row-level security enabled, no policies and no grants to `dealer_app`.
- `rate_limits` is not business-owned data: it holds only counters keyed by action and anonymous ids, and nothing reads it except the definer function. It is listed as an exception to tenancy rule 1 in `docs/rules/tenancy.md`, next to `users`.
- One security definer function, `app.hit_rate_limit(key text, max_hits integer, window_seconds integer) returns boolean`, does an `insert ... on conflict do update` that adds one to the current window and returns whether the count is still within the limit. In the same call it deletes at most 100 expired rows across all keys (windows that ended more than a day ago, found through the `window_start` index), so rows for keys that are never hit again, such as ended sessions, are cleared without a scheduled job.
- Keys name the action and who does it, for example `trade-request:user:{id}`, `trade-request:seller:{id}:buyer:{id}` (checked inside `app.request_trade_access`), `create-business:user:{id}`, `store-event:store:{id}:session:{id}`. Keys never hold IP addresses or other personal data, in line with the analytics rules.
- Each limited action makes this one extra round trip. Limits are fixed windows, which is enough for abuse control. Precise smoothing is not needed.

## Consequences

- No new dependency, account or secret.
- Database load grows by one small write per limited request. If storefront traffic ever makes the event route's limit a hot spot, that one key can move to a hosted store without changing callers (`hitRateLimit(key, max, window)` in `src/lib/rate-limit.ts`).
- The table holds at most about one day of windows. Each call's cleanup removes up to 100 old rows, more than one call ever adds, so it cannot grow without limit.
- Guests on the event route are limited by their session id. A bot that drops cookies is already ignored by the bot filter, and an attacker who mints sessions can only add anonymous counts, never personal data.
