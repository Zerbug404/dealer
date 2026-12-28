# M5 Billing and overview

Weeks 10 to 11 · Status: done

## Goal

A seller turns a confirmed order into a numbered bill, shares it with the buyer on WhatsApp, and records payments against it. The Overview becomes the real business dashboard, and an Analytics page shows the store funnel and top products. Every number comes from stored orders, bills, payments and events.

M5 ends with the acceptance check from the build spec: **bills and every dashboard number are correct for a scripted test session.**

## User-facing scope

| Area | What works at the end of M5 |
| --- | --- |
| Billing settings (workspace, owners) | Under Settings: legal name, address and phone for bills (from business details, editable there), "Document name" choice (Bill or Invoice), VAT on or off, VAT number, VAT rate (default 18 %), and a short footer note (bank details, terms; up to 500 characters). |
| Generate bill (order panel) | Confirmed and completed orders get "Generate bill" (or "Generate invoice"). It issues the next bill number and opens the bill. An order has at most one bill; once issued, the panel shows "View bill" instead. |
| Bill page (workspace) | `/w/{business}/bills/{id}`: bill number (monospace), issue date, seller block (legal name, address, phone, VAT number), buyer block (name, shop, phone, delivery address), lines (name, variant, SKU, unit price, quantity, total), subtotal, discount, delivery, VAT (when on), total, payment status, payments, footer note. Money in bill format (`LKR 12,990.00`). Actions: Download PDF, Print, Send on WhatsApp, Record payment. A clean print layout with no workspace frame. |
| Payments (bill page) | "Record payment": amount (defaults to the balance), method (cash, bank transfer, card, other), date (defaults to today), optional reference. Status is Unpaid, Part paid or Paid from the payments. A payment recorded by mistake is voided with a reason, never deleted; voided payments stay listed, struck through. "Mark paid" on the order panel records the balance as one payment. |
| Bills (workspace) | `/w/{business}/bills`: tabs Unpaid, Part paid, Paid, All with counts; search by bill number, order number or customer; table with bill number, order number, customer, issue date, total, balance and status. Sidebar item "Bills" after Orders. |
| Buyer | The order page `/o/{token}` shows "View bill" once a bill exists, linking to `/o/{token}/bill`: the same bill, read-only, with Download PDF and the payment status (no payment references or void reasons). The seller's WhatsApp share mentions the bill when there is one. |
| Overview (workspace) | Greeting and a range picker (7, 30 or 90 days). Four stat cards: Sales (value of confirmed and completed orders by confirmation date), Orders (orders submitted), Products (active products), Store visits; each with the change against the previous period of the same length, hidden when that period has no data. A chart of Sales, Orders or Visits per day. Needs action strip, shown only when non-empty: pending orders, trade access requests, unpaid bills, unfinished setup steps, each linking to its page. Recent orders (last 5) with price list badge and status. Top selling products (top 5 by confirmed value in the range). Quick actions: Add product, Import products, Create price list, View store. A business with no orders yet keeps the setup checklist as its main content. |
| Analytics (workspace) | `/w/{business}/analytics`, same range picker: funnel (visits, product views, add to cart, checkout started, orders submitted, orders confirmed) with the step-to-step rate; top products by views, by add to cart and by confirmed value; visits per day. Empty state explains that numbers appear after the store's first visitors. |

Staff can generate bills, record and void payments, and see the Overview and Analytics. Only owners change billing settings.

## Rules

- **Bills copy what they show.** Issuing a bill snapshots the seller (legal name or name, address, phone, VAT number, currency) and the buyer (name, shop, phone, delivery address) as JSON, copies the order's lines into the bill, and fixes the VAT rate and every total. Later edits to the order's business details, the settings or the products never change a bill. A bill is never edited or deleted.
- **One bill per order, only for confirmed or completed orders.** A unique index on `bills (business_id, order_id)` makes a second bill impossible. Cancelling an order that has a bill voids the bill (it keeps its number and shows "Void"); payments on a void bill stay on record.
- **Bill numbers have no gaps.** `businesses.next_bill_no` is incremented under `select ... for update` in the issuing transaction. Shown as `{prefix}-B{number, at least 5 digits}` with the order prefix of the business at issue time, copied onto the bill (for example `HL-B00007`).
- **VAT** applies only when the business turned it on before the bill was issued. It is added on top: VAT = round half up of (subtotal − discount + delivery) × rate, computed once on the bill total with `src/lib/money.ts`, rate stored in basis points. Total = subtotal − discount + delivery + VAT. Store prices are therefore VAT-exclusive when VAT is on.
- **Payments** are integer cents, more than zero, and the sum of a bill's non-void payments can never exceed its total (checked in the database under a row lock on the bill). Status: Unpaid (0), Part paid (between), Paid (equal). Each payment and void is written to the order's activity (`bill`, `payment`, `payment_voided`).
- **Overview and Analytics numbers:** sales come from orders (confirmed and completed, by `confirmed_at`); order counts from `submitted_at`; visits, views and funnel steps from `analytics_events`; days are counted in the business's time zone. "Previous period" is the same number of days immediately before. No number is shown that the data cannot back.
- **The buyer's bill** is read through a definer function keyed by the order token and returns buyer-safe fields only: no payment references, void reasons, internal notes or seller list names.
- **PDFs are made on request** from the stored bill (decision 0012), never stored, and are sent with `Cache-Control: private, no-store`.

## Technical scope

1. **Migration 0019, bills and payments (needs approval for dealer-dev):**
   - `bills` (business_id, order_id, number bigint, number_prefix, issued_at, issued_by, seller jsonb, buyer jsonb, currency, vat_rate_bp, subtotal, discount, delivery_fee, vat, total (checks that total = subtotal − discount + delivery_fee + vat), voided_at, paid_total bigint kept by trigger, payment_status `unpaid` | `part_paid` | `paid`), unique (business_id, number), unique (business_id, order_id), index (business_id, payment_status, issued_at desc).
   - `bill_items` (business_id, bill_id, position, product_name, variant_label, sku, unit, unit_price, quantity, line_total): copies, insert only.
   - `payments` (business_id, bill_id, amount > 0, method, paid_on date, reference, recorded_by, created_at, voided_at, voided_by, void_reason); members insert and void only (column grants on the void columns, a trigger refusing any other update); never deleted.
   - RLS on all three; members of the business read; bills and items are written only by `app.issue_bill`.
   - `app.issue_bill(order_id)`, definer, checking that the caller is a member of the order's business: order confirmed or completed, no bill yet, settings read once, number under row lock, snapshots, lines, totals, activity `bill`.
   - A trigger on `payments` locks the bill, refuses payments on void bills and over the total, and keeps `paid_total` and `payment_status`.
   - A trigger on `orders` voids the bill when its order is cancelled.
   - `app.open_order_bill(token, browser hash)` (migration 0029): buyer-safe bill, lines and payment status, for someone who may open the order in full (decision 0030).
   - `order_activity.kind` gains `bill`, `payment`, `payment_voided`.
   - An index on `analytics_events (business_id, kind, occurred_at)` for range counts.
2. **Module `billing`** (`schema.ts`, `queries.ts`, `actions.ts`, `rules.ts`): owns bills, bill_items and payments. `rules.ts`: VAT and totals, payment status, bill number format, balance; pure and unit tested. It reads orders only through `orders` exported functions and settings through `accounts`.
3. **Settings:** `businesses.settings.billing` (typed with defaults in `src/modules/billing/billing-settings.ts`, stored through `accounts` settings sections): `invoiceLabel` (bill or invoice), `vat` (on, rate in basis points, number), `footer`. No new column.
4. **PDF:** `@react-pdf/renderer` (in the approved stack; needs the founder's go-ahead as a new dependency) renders the bill from the stored data in a route handler (`/w/{business}/bills/{id}/pdf`, `/o/{token}/bill/pdf`). Geist is embedded.
5. **Analytics module:** `src/modules/analytics/queries.ts` gains range counts by kind and by day (in the business time zone), the funnel, and top products by views and adds. Sales, order counts, recent orders and top products by value come from `orders` functions. No daily totals table or background job until the raw counts get slow (decision 0012).
6. **Chart:** Recharts (in the approved stack; needs the founder's go-ahead as a new dependency) for the Overview chart and visits per day, wrapped in one `src/ui/chart.tsx` that reads colours from tokens and has a table fallback for screen readers.

## Tickets (one pull request each)

1. Migration 0019 (bills, bill_items, payments, triggers, `app.issue_bill`, `app.bill_by_token`, activity kinds, events index) and Drizzle schema, with isolation tests for every table and function.
2. Billing rules: VAT, totals, number format, payment status and balance; SQL and TypeScript agreement test for VAT rounding.
3. Billing settings in Settings (owners).
4. Generate bill from the order panel and the workspace bill page with print layout; Send on WhatsApp.
5. Payments: record, void, Mark paid on the order panel; activity entries.
6. Bills list and sidebar item.
7. Bill PDF (needs the React PDF go-ahead) and the buyer bill page `/o/{token}/bill`.
8. Overview: range picker, stat cards with change, needs action strip, recent orders, top products, quick actions.
9. Overview chart and Analytics page (needs the Recharts go-ahead).
10. End-to-end flow at 360 px and 1,440 px: a scripted session (visits, views, adds, two orders, one confirmed and billed, part payment, then paid) with every Overview, Analytics and bill number checked against the expected values.

## Acceptance criteria

- A bill can only be issued for a confirmed or completed order, once; numbers per business are unique and gap-free under parallel issuing (database test with concurrent transactions).
- Changing business details, VAT settings, products or prices after a bill never changes it; cancelling the order voids it without freeing its number.
- Payments cannot exceed the total or be recorded on a void bill; status follows the payments, including voids.
- The buyer bill page shows only buyer-safe fields and is not reachable without the order token; a member of business B cannot read or change A's bills, lines or payments (isolation tests).
- Every Overview and Analytics number equals the expected value for the scripted session, with days in Asia/Colombo.
- Every new screen has empty, loading, error and full states at 360 px and 1,440 px and passes axe; the bill prints on one A4 page for up to 20 lines.

## Needed from the founder for M5

- Approval before migration 0019 is applied to `dealer-dev`.
- Go-ahead for two dependencies from the approved stack: `@react-pdf/renderer` (bill PDF) and `recharts` (charts).
- Confirmation that VAT is added on top of store prices when a business turns VAT on (the spec's default), rather than included in them.
