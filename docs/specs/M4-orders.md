# M4 Checkout, WhatsApp and orders

Weeks 8 to 10 · Status: done

## Goal

A buyer fills a cart on a store, checks out in three taps as a guest (two when signed in), and lands in WhatsApp with a message that carries the order number, total and a secure order link. The order is saved in DEALER before WhatsApp opens (decision 0004). The seller sees it in Orders, edits it while it is pending, confirms or declines it, and shares it back on WhatsApp. A signed-in buyer sees the same order under Purchases.

M4 ends with the acceptance check from the build spec: **a phone order is saved, appears in the inbox, is edited, confirmed and shared on WhatsApp.** Bills and payments are M5.

## User-facing scope

| Area | What works at the end of M4 |
| --- | --- |
| Add to cart (store) | Product cards get a cart button (44 px), the product page an "Add to cart" button with a quantity stepper. Quantities respect the product's minimum order and pack size: a whole number of packs, at least the minimum (minimum 12 in packs of 6 allows 12, 18, 24...). Out-of-stock variants cannot be added. The store header shows a cart button with the item count. |
| Cart (store) | `/s/{slug}/cart`: lines with image, name, variant, the buyer's price list label, unit price, quantity stepper, line total and remove; summary with subtotal, delivery and total; "Free delivery over Rs X" progress when the store sets it. Products that became unavailable are shown as removed with a short note; prices always come from the server at the time of viewing. Empty cart state links back to products. A signed-in buyer sees who the order is for, and can change it when they have several businesses. A cart holds 100 different items. When an add changes nothing (the cart is full, or the browser cannot save it), the store says so instead of confirming it. When the store's minimum or pack size changes a quantity, the cart and checkout name the item and both quantities. |
| Checkout (store) | Stepper Cart, Details, Review, Submit. Details: full name and WhatsApp number (required), shop name and delivery note (optional), pickup or delivery (only the methods the store offers), address when delivery is chosen. A signed-in buyer acting for a business gets their name, business and number filled in. One without an active business orders for themselves, and is told the order will be in Your purchases. One with several businesses sees which one the order is for and can change it; with none chosen on this device they must choose before Review ([decision 0033](../decisions/0033-choosing-who-an-order-is-for.md)). Review names the business again. Review: the full order and details, with "This is sent to {store} as an order request on WhatsApp." On desktop cart, details and summary sit side by side; on phones one step per screen with a fixed bottom button. |
| Submit | "Send order on WhatsApp" saves the order, empties the cart and opens WhatsApp with the store's message. The confirmation screen shows the order number and link, with "Open WhatsApp again" if it did not open. If a price or availability changed since the review, nothing is saved and the review shows what changed. |
| Order page (buyer) | `/o/{token}`: store name, order number, date, status, lines, totals, delivery details, the decline reason when declined, and "Message {store} on WhatsApp". The full order opens for the buyer and the seller's team; the link alone shows a short view and the way in (decision 0030). `noindex`, never cached for others, one fixed preview in chat apps. |
| Orders (workspace) | Status tabs with counts (Pending, Confirmed, Completed, Declined, Cancelled, All); search by number, customer name or phone; date filter; table with number, customer and type (guest or business), date, total and status; CSV export of the filtered list. A pending-orders count pill in the sidebar. |
| Order panel (workspace) | Side panel on desktop, full page on phones: number (monospace, copy button), date, channel, status badge; buyer card (name, business, WhatsApp link, price list, "Approved buyer" badge for trade orders); delivery; items; subtotal, delivery, discount, total. Tabs: Items, Notes and activity, Customer. Actions only for the current status: Pending: edit quantities, remove lines, one discount, add a note, Confirm, Decline (reason required). Confirmed: Send on WhatsApp, Complete, Cancel (reason required). Completed, Declined, Cancelled: read only, notes still allowed. |
| Purchases (workspace) | Orders placed by the business as a buyer, newest first, with store, number, date, total and status; each opens the buyer order page. |
| Checkout settings (workspace, owners) | Order number prefix (default from the business name, 2 to 6 letters), pickup on or off, delivery on or off with a flat fee and an optional free-delivery threshold, and the WhatsApp message wording with the required parts shown as fixed chips (number, item count, total, link). Line breaks and blank lines are kept in the saved and sent message, and the preview shows them with WhatsApp's formatting (`*bold*`, `_italic_`, `~strikethrough~`, code, lists, quotes). |
| Overview | The setup checklist gains "Set up checkout", done once the owner saves checkout settings. |

Staff can work orders (edit, confirm, decline, complete, cancel, notes) but cannot change checkout settings (glossary: settings are owner-only).

## Rules

- **The server prices every order.** The cart in the browser holds only variant ids and quantities. Unit prices are resolved on the server when the cart is shown and again, inside the database, when the order is submitted: Retail for guests and buyers without access, the approved list's price for an approved buyer (the same rule as `resolvePrices`, with a test that the SQL and the TypeScript agree on every case). Trade prices never reach a browser that is not entitled to them, so the cart page follows the M3 caching rules.
- **What the buyer reviewed is what is saved.** Submit sends the reviewed total; if the database's total differs, or a line is no longer available, nothing is saved and the buyer reviews again.
- **Sending again never orders twice.** Each checkout carries a random id that is saved with its order. The same id at the same store gives back the saved order, before any other check ([decision 0028](../decisions/0028-sending-a-checkout-again.md)).
- **Orders copy what they show.** Each line copies product name, variant label, SKU, unit, unit price, quantity and line total; the order copies the price list name (seller side) and label (buyer side), store name and currency. Later edits to products, prices, lists or the business never change an order.
- **Numbers never repeat or skip.** `next_order_no` is incremented under `select ... for update` in the submit transaction. The order keeps its prefix as it was, so changing the prefix later does not rename old orders. Shown as `{prefix}-{number, at least 5 digits}`, for example `HL-00042`.
- **Transitions** live in `src/modules/orders/rules.ts`: pending → confirmed | declined; confirmed → completed | cancelled. Nothing else. Only pending orders can be edited. Confirming records the final totals and `confirmed_at`.
- **Every change is recorded** in `order_activity` in the same transaction: created, edited (what changed, before and after), discount, note, confirmed, declined (reason), completed, cancelled (reason), shared.
- **Edits keep the copied prices.** The seller changes quantities, removes lines and sets one discount (an amount, never above the subtotal). At least one line must remain; to drop everything they decline. Minimum order and pack size apply to the seller's edits too (checked by the edit action with the product's current rules).
- **The order link** is `/o/{token}` with a 32-byte random token (URL-safe base64), made by the database when the order is saved, so no caller can choose it. A seller's owner or staff can replace it. If the store is later suspended, the link alone says nothing about the order, and the buyer still opens it. The page reads through a definer function that returns only what the visitor may see (decision 0030): never internal notes, activity, other orders, the seller's list names or stock numbers.
- **An order's buyer is chosen, never guessed.** Someone with several businesses chooses one; the prices are read again for it, and nothing is saved when nothing is chosen or when the page and the server disagree (decision 0033).
- **A business cannot order from its own store.** Members of the seller see the store as guests do but checkout tells them to use a different account.
- **Abuse limits** (decision 0010): submitting is limited per anonymous session (10 an hour) and per store (300 saved orders an hour), checked inside the submit function. Guests also pass Cloudflare Turnstile (ticket 9), verified on the server before the order is saved. The session limit alone is weak (a script can send a new session id each time), so Turnstile and the store limit are the real caps. Limits keyed by IP address or phone number are not used, because rate-limit keys hold no personal data (decision 0010).
- **WhatsApp:** checkout opens `https://wa.me/{seller number}?text={message}`; the seller's share opens `https://wa.me/{buyer number}?text=...` with the status and the same link. Click-to-chat only, no API. Numbers are stored in international form (`94771234567`), parsed from the formats Sri Lankans type.
- **Analytics** records `add_to_cart`, `checkout_started`, `order_submitted` and `order_confirmed` events through the existing route and functions, still without personal data.
- **Personal data:** customer name, phone, shop name and address live only on the order. A guest's details are remembered in the browser for the next checkout at the same store, never in cookies the server reads for anything else.

## Technical scope

1. **Migration 0017, orders (needs approval for dealer-dev):**
   - `orders` (business_id = seller, buyer_business_id null for guests, buyer_user_id, number bigint, number_prefix, token unique, status, source `guest` | `business`, customer_name, customer_phone, shop_name, delivery_method `pickup` | `delivery`, delivery_address, note, store_name, price_list_name, price_list_label, subtotal, delivery_fee, discount, total (bigint cents, checks that total = subtotal + delivery_fee - discount and discount ≤ subtotal), currency, decline_reason, cancel_reason, submitted_at, confirmed_at, completed_at, declined_at, cancelled_at, session_id), unique (business_id, number), indexes (business_id, status, submitted_at desc) and (buyer_business_id, submitted_at desc).
   - `order_items` (business_id, order_id, variant_id nullable on delete set null, product_name, variant_label, sku, unit_price, quantity > 0, line_total), foreign keys keeping order and item in one business.
   - `order_activity` (business_id, order_id, actor_user_id, kind, details jsonb ≤ 4 KB, created_at); insert only, no update or delete.
   - RLS: members of the seller read orders, items and activity and update orders through column grants (status columns, discount, totals, reasons, timestamps); lines can be changed or removed only while the order is pending (trigger), and a deferred check keeps the subtotal equal to the lines and at least one line; orders and activity are never deleted. A trigger enforces the status transitions and the pending-only edit rule in the database as well. Members never read `orders.session_id` (column grants), and status moves and the submit are written to the activity by the database itself; members add only notes, edits, discounts and shares.
   - Definer functions, each checking its caller:
     - `app.submit_order(store_slug, buyer_business_id, session_id, lines jsonb, details jsonb, expected_total)`, no temporary tables (definer hardening): store active; caller is a member of the buyer business when one is given (and approved access decides the list), not a member of the seller; at most 100 lines; checks product status, stock tracking, minimum order and pack size; checks rate limits; prices lines from Retail or the list; takes the next number under row lock; inserts order, items and the created activity; returns number, token and total, or a typed refusal (`changed`, `unavailable`, `quantity`, `method`, `limited`, `refused`). The session limit is checked first; the store-wide limit is spent only by submits that are about to save an order, so probes cannot block a store's checkout.
     - `app.open_order(token, browser hash)` (migration 0029): the order as this visitor may see it, or nothing.
     - `app.my_purchases(buyer_business_id, page_size, page_offset)`: for members of that business only.
     - `app.my_own_purchases(page_size, page_offset)` (added by migration 0027): the orders the caller placed for themselves (`source = 'guest'` with their `buyer_user_id`). Shown at `/account/purchases` as Your purchases. Orders are never moved between a person and a business: checkout sends who it said the order is for, and nothing is saved when that has changed. When a store deletes a customer's details the order leaves their list too; its link still works.
     - `app.store_checkout()`: inside a store context, the store's pickup and delivery options, delivery amounts and order message for the cart and checkout pages, nothing else from its settings.
   - `analytics_events.kind` gains `add_to_cart`, `checkout_started`, `order_submitted`, `order_confirmed`.
2. **Module `orders`** (`schema.ts`, `queries.ts`, `actions.ts`, `rules.ts`): owns the three tables. `rules.ts` holds transitions, totals, edit validation, quantity steps, number formatting and the WhatsApp message builder, all pure and unit tested. Actions go through `withBusiness`; edits lock the order row first (`for update`) so two staff cannot apply conflicting edits.
3. **Storefront:** the cart is a small client store in `localStorage` keyed by store id (`dealer:cart:{storeId}`), holding variant ids and quantities only. Cart and checkout pages are dynamic and read the variants with the store read path (a new catalog function for a list of variant ids) and the buyer's prices with `storePrices`, as the M3 store pages do. The submit server action calls `app.submit_order` in its own `withUser` or `withGuest` transaction, never combined with a store context (decision 0009).
4. **Settings:** `businesses.settings.checkout` (typed with defaults in `src/modules/accounts/settings.ts`): prefix, pickup, delivery, fee, free-delivery threshold, message template. No new column.
5. **Phone numbers:** `src/lib/phone.ts` parses and formats Sri Lankan and international numbers for WhatsApp links, with tests. No new dependency.

## Tickets (one pull request each)

1. Migration 0017 (orders, items, activity, policies, triggers, definer functions, analytics kinds) and Drizzle schema, with isolation tests for every table and function.
2. Order rules: transitions, totals, edit validation, quantity steps, number format, WhatsApp message, phone parsing; SQL and TypeScript price agreement test.
3. Checkout settings page. Its sidebar item and the Overview step arrive with ticket 5, once buyers can place orders, so no setting is offered before it has an effect.
4. Cart: add to cart on cards and product page, header cart button, cart page with server prices.
5. Checkout and submit (plus the Checkout sidebar item and the Overview step "Set up checkout"): details, review, submit, WhatsApp hand-off, confirmation; changed-price and unavailable handling.
6. Buyer order page `/o/{token}` and Purchases.
7. Orders list: tabs, counts, search, filters, CSV export, sidebar pill.
8. Order panel: details, edit while pending, discount, notes and activity, confirm, decline, complete, cancel, Send on WhatsApp.
9. Turnstile on guest checkout: guests pass Cloudflare's check before the order is saved; signed-in buyers skip it. Without `TURNSTILE_SECRET_KEY`, production refuses guest orders. Checked on the live site by the founder on 2026-12-22: the challenge passed, the order was saved and WhatsApp opened.
10. End-to-end flow at 360 px and 1,440 px: guest and approved buyer order, seller edits, confirms and shares; page-data checks; analytics events.

## Acceptance criteria

- A guest on a 360 px phone goes from cart to WhatsApp in three taps, and the order exists before WhatsApp opens (checked in the database in the e2e test).
- An approved wholesaler's order carries their list's prices; a guest's carries Retail; a tampered cart (changed ids, quantities below the minimum, a product hidden meanwhile, a forged buyer) is refused or repriced on the server.
- Order numbers per business are unique and gap-free under parallel submits (database test with concurrent transactions).
- Only the actions allowed for the current status are shown, and the database refuses every other transition. Every action appears in Activity.
- Editing a product, price, list or the business after an order never changes that order.
- The order link page shows only what decision 0030 allows the visitor and is not reachable without the token; a member of business B cannot read or change A's orders, items or activity, or guess A's order links (isolation tests).
- Every new screen has empty, loading, error and full states at 360 px and 1,440 px, passes axe, and keeps 44 px touch targets on the store and checkout.

## Needed from the founder for M4

- Approval before migration 0017 is applied to `dealer-dev`.
- A Cloudflare account (free) with a Turnstile site key and secret for ticket 9; everything else proceeds without it.
