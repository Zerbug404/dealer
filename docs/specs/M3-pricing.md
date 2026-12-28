# M3 Price lists and trade access

Weeks 7 to 8 · Status: done

## Goal

A seller keeps one catalogue and offers it at different prices to different kinds of buyer. Guests and unapproved buyers see Retail. A reseller or wholesaler signs in, asks for trade access from the store, and once the seller approves them with a price list, they see that list's prices on every store page. Nobody else ever receives those prices, not even in page data.

M3 ends with the acceptance check from the build spec: **guest, reseller and wholesale buyers each see the right price.** Ordering at those prices is M4.

## User-facing scope

| Area | What works at the end of M3 |
| --- | --- |
| Price Lists (workspace, owners) | A list of the business's price lists: Retail first (always there, cannot be renamed into something else or deleted), then the others with buyer count. Create and edit: name (for example Reseller), buyer-facing label (for example "Reseller price"), "Show Retail crossed out", and a default rule: **enter prices** or **percentage off Retail** (0.01 to 99.99 %). Delete a list only when no buyer uses it; otherwise the message says how many buyers to move first. |
| Prices in the product form | A "Prices" section per variant: Retail plus one field per price list. Empty means the list's rule applies; the field's hint shows the calculated price ("Rs 10,392 from 20 % off"). Staff can edit prices like other product fields. |
| Products table | Retail plus up to two chosen price lists as columns (the choice is kept per person and business in the browser). The price list filter shows products with an entered price in that list. Bulk edit gains "Set price in a list" and "Change a list's prices by percentage", with a preview of the first changes before applying. |
| Import and export | Export adds one column per price list ("Price: Reseller"). Import can map columns to price lists; an empty cell leaves that list's price alone, a cell with `-` removes the entered price. |
| Trade access (store, buyers) | When the store has at least one list besides Retail, the store tabs gain "Trade prices", and the store home, the product list and the product page show a quiet "Trade prices available" link to `/s/{slug}/trade` (once per page rather than on every card, so cards keep one touch target). That page asks a guest to sign in with Google (and to create a business if they have none), then shows a request form: "Buying as" (their business, chosen when they have more than one), optional message (up to 500 characters). After sending it shows the status: requested, approved (with the list label), declined, or revoked. |
| Prices on the store | An approved buyer sees, on every store page, the price from their list, the list label as a badge, and Retail crossed out when the list says so. Filters and sort by price use the price they see. A buyer whose access is declined or revoked sees Retail on their next page view. |
| Trade Access (workspace, owners) | Requests tab (newest first): buyer business name, type, city, message, date; Approve with a price list, or Decline. A count of open requests in the sidebar, for owners. |
| Customers (workspace, owners) | Approved buyers: business name, type, city, price list, approved date, and since decision 0039 their orders, confirmed total and last order. Change the list, or Revoke (after confirming). Declined and revoked records are listed under a filter so a buyer is never silently re-approved. |
| Overview | The setup checklist gains "Create a price list", done once the business has a list besides Retail. |

Staff can see and edit prices (product work) but cannot create price lists, decide requests or change customers (glossary: price lists and trade access are owner-only).

## Rules

- **One resolver.** `resolvePrices(lists, variants, accessList)` in `src/modules/pricing/rules.ts` is the only place a price is worked out: an entered price in the buyer's list wins; otherwise the list's percentage off Retail, rounded half up to the cent once per variant (`src/lib/money.ts`); otherwise Retail. Everything (store, workspace previews, exports, M4 cart and orders) calls it.
- **Trade prices never reach a browser that is not entitled to them.** The server decides which list applies before any price leaves the database layer. Guests, signed-in people without approved access, and people approved by a different seller get Retail only. Page data, Open Graph tags, the event route and error messages are checked for this in tests.
- **Who is the buyer.** A signed-in person acting for one of their businesses. The store reads it on the server from the session and a "buying as" cookie that holds a business id. With several businesses and no choice on this device, nobody is chosen: store pages show Retail until they choose (decision 0033). The cookie is httpOnly, Secure and SameSite=Lax, set only by a server action, and never trusted on its own: every definer function re-checks that the caller is a member of that business. Owners and staff of the buyer business may both send requests.
- **One record per seller and buyer.** Statuses: requested → approved | declined; approved → revoked; the seller can change an approved record's list. Approve and decline apply only to a requested record, changing the list only to an approved one. A record has a price list exactly when it is approved: decline, revoke and reopen clear it. A declined or revoked buyer can send a new request, which reopens the same record as requested, at most once every 7 days counted from `decided_at`.
- **A business cannot request access from itself.** Members of the seller see Retail on their own store, as guests do (they see their prices in the workspace).
- **Only the seller's owner decides,** and every decision records who and when (`decided_by`, `decided_at`).
- **Cross-business reads are narrow.** The seller reads only the buyer business's public fields (name, type, city) through a definer function, and only for businesses with a trade access record with that seller. The buyer reads only their own record's status and the list label, never other buyers or the seller's list names.
- **Requests are limited** to 10 per person per hour and 3 a day per seller and buyer business (`trade-request:seller:{id}:buyer:{id}`), so one attacker cannot use up other buyers' quota. The limit is checked inside `app.request_trade_access`, so no caller can skip it.
- **Trade prices are never cached for others.** A store page or route that calls `storePrices` is dynamic and sends `Cache-Control: private, no-store`. No `use cache`, ISR or fetch cache ever holds trade prices; any cached store output is Retail only and keyed by store id. Metadata and Open Graph images always use Retail.

## Technical scope

1. **Migration 0012, pricing (needs approval for dealer-dev):**
   - `price_lists`: add `show_retail_strike boolean not null default false`, `percent_off_bp integer` (basis points, 1 to 9,999, null for "enter prices"). Owner-only insert, update and delete policies for non-Retail lists; Retail stays insert-only by `app.create_business`. `trade_access.price_list_id` references it `on delete restrict`, and only approved records hold a list, so a list can be deleted once no approved buyer uses it.
   - `prices` (business_id, price_list_id, variant_id, price bigint ≥ 0), unique (price_list_id, variant_id), foreign keys that keep list and variant in the same business, index (business_id, variant_id). Members read and write; RLS by `business_id`.
   - `trade_access` (business_id = seller, buyer_business_id, price_list_id, status, message, requested_by, requested_at, decided_by, decided_at), unique (business_id, buyer_business_id), checks that seller and buyer differ and that `price_list_id is not null` exactly when `status = 'approved'`, index (buyer_business_id). Only the seller's owners read and update their rows; buyers never touch the table directly.
   - Definer functions, each checking `app.current_user_id()`:
     - `app.request_trade_access(store_slug, buyer_business_id, message)`: the caller must be a member of the buyer business; the store must be active; checks the rate limits; inserts or reopens the record and returns its status.
     - `app.my_trade_access(store_slug, buyer_business_id)`: the buyer's own record status, plus the list label and strike setting only when approved; or nothing.
     - `app.trade_prices(store_slug, buyer_business_id, variant_ids uuid[])`: only for an approved record and a member caller, only for variants of active products of that store, at most 200 ids; returns resolved inputs (entered price or percentage per variant) for that one list. Returns nothing, never an error, when the caller is not entitled.
     - `app.trade_catalog_page(store_slug, buyer_business_id, filters, sort, page_size, page_offset)`: for an approved member caller only, the page's ordered product ids, the total count and their resolved prices, over active products only, so price filters and sort use the buyer's prices. Guests and unentitled buyers filter and sort on Retail in `withStore` as in M2.
     - `app.trade_buyers()`: for owners of the current business only, public fields (name, type, city) of buyer businesses that have a record with it.
2. **Module `pricing`** (`schema.ts`, `queries.ts`, `actions.ts`, `rules.ts`): owns `price_lists`, `prices`, `trade_access`. Catalog asks pricing for prices through `pricesForVariants(businessId, variantIds)`; storefront asks through `storePrices(slug, buyer, variantIds)`. No other module reads these tables.
3. **Storefront:** store queries keep returning Retail; a page that shows prices calls `storePrices` for the variants on it, after the catalog read, in a separate `withUser` call that sets only `app.user_id` (the store context and the user context never combine, decision 0009). Guests skip it entirely. When an approved buyer filters or sorts by price, the product list comes from `app.trade_catalog_page` instead, so pagination and counts stay correct and use only that buyer's prices.
4. **Shared rate limiter (decision 0010, no new service):** a `rate_limits` table (key, window_start, count) written only by `app.hit_rate_limit(key, limit, window)`, which increments under the row lock and returns whether the call is allowed. Used by trade requests now, and by guest checkout (M4), the store event route and business creation as the M2 and M0 decisions planned. Each call also removes up to 100 windows that ended over a day ago, across all keys, so ended sessions leave nothing behind. The table has no `business_id` and is listed as an exception in the tenancy rules. A unit of work stays one database round trip.
5. **Import, export and bulk edit** reuse the M1 code paths; price list columns are resolved by list name inside the business, never by an id from the file.
6. **Bot protection.** The build spec puts Cloudflare Turnstile on checkout and trade access requests. Trade requests need a signed-in Google account and are rate limited, so M3 ships without Turnstile; Turnstile arrives with guest checkout in M4, where people are not signed in. That needs a Cloudflare account and keys from the founder.

## Tickets (one pull request each)

1. Migration 0012 (pricing tables, policies, definer functions) and Drizzle schema, with isolation tests for every table and function.
2. Pricing rules: `resolvePrices` and percentage maths, unit tested (rounding, entered price wins, zero and maximum prices).
3. Price Lists page: list, create, edit, delete with the in-use check; Overview step "Create a price list".
4. Prices in the product form and the products table columns and filter.
5. Bulk price changes per list with preview; export and import columns per list.
6. Rate limiter (migration 0013 or inside 0012, decision 0010) with tests, and its use on business creation and the event route.
7. Buyer flow: "Trade prices available" link, `/s/{slug}/trade` page, sign-in return, "buying as", request and status.
8. Trade Access requests page and sidebar count; approve with a list, decline.
9. Customers page: change list, revoke, declined and revoked filter.
10. Trade prices on the store: resolved per buyer on every store page, badges and crossed-out Retail, price filters and sort; e2e and page-data checks for guest, reseller, wholesale and revoked buyers.

## Acceptance criteria

- One seller with Retail, Reseller (entered prices) and Wholesale (20 % off) lists: a guest, a signed-in person without access, an approved reseller, an approved wholesaler and a revoked buyer each see exactly the right price on home, products, product page and search, at 360 px and 1,440 px.
- No response to anyone but the approved buyer of a list contains that list's prices or label, checked in the HTML and the streamed page data, not only on screen.
- A buyer approved by seller A sees Retail at seller B.
- Changing a buyer's list or revoking them changes what they see on their next page view.
- Cross-business tests for every new table, function, action and route (the `tenant-isolation-tests` skill), including a member of business B guessing ids of A's lists, prices and records.
- Every new screen has empty, loading, error and full states at 360 px and 1,440 px, passes axe, and keeps 44 px touch targets on the store.

## Needed from the founder for M3

- Approval before migration 0012 (and the rate limiter migration if separate) is applied to `dealer-dev`.
- For M4, not M3: a Cloudflare account for Turnstile keys.
