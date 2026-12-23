# 0018 Buying and selling in one business

Date: 2026-12-22 · Status: direction agreed by the founder; design rules proposed. Nothing is built.

## Context

A business on DEALER can sell, buy or do both (`docs/glossary.md`). An order is one record: a sale to the seller and a purchase to a signed-in buyer. This record keeps later work on either side from breaking that. The MVP scope does not change.

## Agreed direction

- One business identity covers buying and selling.
- Placing orders stays free for guests and registered buyers, and registered buyers keep useful basic purchase tools.
- Buying and selling capabilities, limits and terms are configured separately.
- Existing orders, bills, payment records and exports stay available whatever happens to a subscription.

## Proposed design rules

1. Never split a business into a buyer account and a seller account. What it may do on each side is a separate fact.
2. The end or change of one side's terms does not affect the other side.
3. This changes rule 3 of decision 0017: a business has at most one current agreement for each side, not one in all.
4. An order stays one record owned by the seller. The buyer reads it through definer functions that return buyer-safe fields.
5. Anything a buyer adds for itself (notes, categories, budgets) belongs in a table with the buyer's `business_id`, never on the seller's order.
6. Buyer reports use only the buyer's own orders. They never show a seller's price lists or another buyer's prices.
7. Amounts in different currencies are never added together.
8. A limit never stops an order, removes an existing trade connection or hides existing records.

## Constraints in today's code

- `app.create_business` gives every business a store address and an active store. There is no way to buy without having a store.
- A signed-in person without a business orders as a guest, so the order has no `buyer_business_id`. Migration 0027 lists it in their own purchases (`/account/purchases`); it never moves to a business they create later. Someone with an active business cannot yet choose to order for themselves.
- `app.my_purchases` returns a page of orders without filters, and there is no purchase export or supplier list.
- `app.bill_by_token` gives buyers the bill's payment status and paid total, not each payment.
- `owner` and `staff` apply to the whole business, so buying and selling cannot have different permissions.
- `app.is_member_of` requires an active business, so suspension also closes a business's purchases. That suits abuse and is another reason not to use it for subscriptions.

## Consequences

- No code, table, limit or dependency is added now.
- Each constraint above is changed only when an approved spec needs it.
