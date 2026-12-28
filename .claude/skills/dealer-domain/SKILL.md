---
name: dealer-domain
description: DEALER business rules for pricing, trade access, orders, bills and analytics. Use for any feature work that touches products, prices, buyers, orders, bills or analytics.
---

# DEALER domain rules

Read `docs/glossary.md` first and use its terms in code, tests and UI copy.

## Pricing

1. Every business has one Retail price list (`is_retail = true`), created with the business and never deleted. Every variant has `retail_price`.
2. Other price lists have `name`, `label`, `show_retail_strike`, and optional `percent_off_bp` (percentage off Retail in basis points: 2,000 = 20 %).
3. Price of a variant in a list: an entered row in `prices` wins; otherwise `retail_price` less `percent_off_bp`, rounded half up to the cent; otherwise retail.
4. Price for a visitor: the list of their **approved** trade access with this seller, else Retail. Resolve on the server. Never send trade prices to a browser that is not entitled to them.
5. In TypeScript the rule is `resolvePrices` in `src/modules/pricing/rules.ts`; never reimplement it there. The database repeats it where it prices for itself (`app.trade_catalog_page`, `app.submit_order`): change them together.

## Trade access

- Only signed-in users acting for a business can request. One record per (seller, buyer).
- Statuses: `requested` -> `approved` | `declined`; `approved` -> `revoked`; `declined` | `revoked` -> `requested` (the buyer may ask again 7 days after the decision); the seller can change the price list of an approved record.
- Only the seller's owner can decide.

## Orders

- Checkout creates the order first (`pending`, 32-byte random `token`, number from `next_order_no`), then the client opens `https://wa.me/<seller number>?text=<encoded message>`.
- Message to seller: `Hello {store}, I'd like to place order {number}: {items}, total {total}. Order details: {link}`, where `{items}` reads "1 product, 10 pieces", or only "3 products" when the lines have different units. Business can edit the template; number, items, total and link are always present.
- Transitions (implement in `src/modules/orders/rules.ts`): pending -> confirmed | declined; confirmed -> completed | cancelled. Nothing else.
- Only pending orders can be edited (quantities, remove lines, one discount). Every change writes `order_activity`.
- Declining or cancelling needs a reason, shown on the buyer's order page.
- Lines copy product name, variant label, SKU, unit, unit price; the order copies price list name.
- Minimum order quantity and pack size are enforced in the cart and again on the server.

## Bills

- Only for confirmed or completed orders. Number from `next_bill_no`, gap-free, in the same transaction.
- Snapshot seller details (legal name, address, phone, VAT number) and buyer details at issue time.
- VAT only when the business enables it, at its configured rate.
- Payment status from `payments`: unpaid, part paid, paid.

## Analytics

- Events: `visit`, `product_view`, `add_to_cart`, `checkout_started`, `order_submitted`, `order_confirmed`.
- Anonymous `session_id` cookie; one `visit` per session, which ends after 30 minutes without activity; skip bots and members of the business.
- Sales figures come from orders (confirmed and completed, by `confirmed_at`), not from events.
- No personal data in events.

## Out of scope for the MVP

Plan tiers, feature flags, staff-entered orders, quotations, online payments, WhatsApp API, chat, inventory deduction, wishlists, follow, verification, subdomains. Do not build them or leave placeholders for them.
