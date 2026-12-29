# Tenancy rules

The most expensive mistake in this product is one business seeing another business's data. These rules exist to make that impossible by default.

1. **Every business-owned table has `business_id uuid not null`**, a foreign key to `businesses`, and an index that starts with `business_id`. The only tables without it are `users`, `rate_limits` (anonymous request counters, reachable only through the `app.hit_rate_limit` definer function, with RLS on and no grants; decision 0010), `platform_admins` (reachable only through the admin definer functions, with RLS on and no grants; decision 0013) and `admin_access_log` (who got or lost admin access; append-only, same protection; decision 0014), `seller_invitations` (who may set up a store, written before the business exists; same protection; decision 0032), `beta_page`, `beta_registrations` and `beta_log` (people who ask to join, before any business exists; same protection; decision 0044) and `demo_access` (who may open the demos, written before the person has an account; same protection; decision 0045).
2. **Row-level security is enabled on every table.** Policies allow a row only when `business_id = current_setting('app.business_id')::uuid`. Storefront reads use separate, narrower policies (active products of active businesses whose store is open; before that, only for its team and an admin who was asked to open it, decision 0032).
3. **The app connects as a role without `BYPASSRLS`.** The service role key is used only in background jobs that set `app.business_id` themselves. Platform admin code uses definer functions that check `platform_admins` (decision 0013).
4. **Workspace code uses `withBusiness(businessId, userId, fn)`**, which:
   - checks the user is a member of the business (and the role, when an action needs one),
   - opens a transaction,
   - runs `set_config('app.business_id', ..., true)` and `set_config('app.user_id', ..., true)`,
   - runs `fn` with that transaction.
   Raw database access outside `withBusiness` is a review failure.
5. **IDs in URLs are never trusted.** A product, order or price list id from a request is always looked up inside the current business.
6. **Cross-business tests are required** for every new table, server action and route: create business A and business B, act as a member of A, and assert that B's rows are invisible and unchangeable. Use the `tenant-isolation-tests` skill.
7. **Trade access is the only sanctioned cross-business read.** A buyer business sees a seller's prices for exactly one price list, resolved on the server.
8. **Order links** (`/o/{token}`) use a 32-byte random token. The database decides who sees the full order (decision 0030); the link alone gives a short view. They never expose internal notes or other orders. `order_access` (recognised browsers) has `business_id`, RLS and no grants: only definer functions reach it.
9. **Product photos** open at `/images/...` only while buyers may see the product; the storage policies decide (decision 0041). Any new way to hide a product or close a store calls `closePhotosLater`.
10. **Demos** (decision 0045): a master has no members and takes no orders; a copy opens for its one person while their access lasts. Demo and real businesses never trade. Any new outside effect (email, message, upload, payment) refuses demos with `demoKind` and `app.is_demo`, and has a test.
