# 0021 Storefront cards, quantities and cart

Date: 2026-12-23 · Status: direction agreed by the founder, for after the MVP is accepted. This is not approval to start building, and nothing is built.

## Context

The founder asked for one assessment of product cards, quantity controls, the cart and checkout. The reasoning and sketches are in [Storefront cards and cart: assessment](https://claude.ai/artifact/1GsiTxDpfjPm2LReWfPrc1). Today a card does not show the minimum order or pack size, quantities cannot be typed, and the phone cart's "Check out" moves down with every item.

## Decision

1. **The Add button becomes the quantity control** and stays that way while the product is in the cart. Before the first add it says how many it adds ("Add 24"). The number can be typed.
2. **Minimum order and pack size are always visible** on the card, product page and cart.
3. **The cart opens only when the buyer asks.** One cart panel serves both sizes: from the right on desktop, from the bottom on phones. The cart page stays.
4. **Phones get one slim cart strip** above the bottom bar when the cart has items, and checkout stays in reach.
5. **Exact stock stays hidden by default.** Letting a seller choose to show it is an option for later.

## Design rules

1. A quantity never changes without telling the buyer what it was, what it is now and why. This covers rounding to a pack, minimums, and rules the seller changed later.
2. The store confirms an add only when the cart really changed.
3. Quantity rules stay in `src/modules/orders/rules.ts`, and the server prices every cart and order as it does now. An option sheet or cart panel gets prices for that buyer only; guests never receive trade prices.
4. Minimums and packs apply to each variant.
5. Only the first add of a product counts as `add_to_cart`.
6. No ratings, sold counts, wish lists or countdowns: the store has no such data.
7. The brand, tokens, 44 px targets and WCAG 2.2 AA rules stay as they are.

## Order of work

1. After acceptance and after the checkout fix in decision 0019, before the first pilot buyers: quantity control with typing, visible order rules, whole photos and a card for products without one, phone strip, checkout in reach, a request limit on the cart price check.
2. Option sheet, cart panel, shorter phone header, undo after removing, "Edit cart" in Review.
3. List view, bulk ordering by SKU, and ordering again from a past purchase, when pilot buyers need them.
4. Later, each with its own spec and migration: a stock visibility setting for sellers, quantity discounts, minimums across mixed variants.

## Consequences

- Steps 1 and 2 need no migration.
- A stock visibility setting changes what the store read path may return, so it needs a security review. Hidden must stay the default for every existing and new business.
- Each step needs its own spec and approval.
