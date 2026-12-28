# 0033 Choosing who an order is for

Date: 2026-12-27 · Status: plan approved by the founder on 24 December (parts A and B of package 6). The merge and release need their own approval. No database change.

## Context

An order belongs to its buyer for good (decision 0019). A person with several businesses got the last one they used, or the first by name without being asked. Checkout named it, but only a store's Trade prices page could change it. On computers, stores had no link to the buyer's account.

## Decision

1. **Nobody is chosen for the buyer.** With several active businesses and no choice on this device, there is no buyer: store pages show Retail and checkout does not go on to Review. A remembered business that they left or that was suspended counts as no choice. With one active business that one is the buyer, and with none the person orders for themselves, as before.
2. **The choice is made in the cart or in Details.** Review repeats the name as plain text. If the buyer changes while an order is being reviewed, the page goes back to Details.
3. **Prices and the buyer's name always belong together.** The priced cart says which business it was priced for (`pricedFor`). The page shows amounts and the send button only when that is the business it names. Late answers are dropped.
4. **The server decides again when saving.** It refuses when nothing is chosen (`choose`), when the page names another buyer than the server finds (`buyer`), and when the total is not that buyer's (`changed`). The database checks membership and prices as before.
5. **The choice is the existing "buying as" cookie**: 180 days, for all stores, only a preference. It is checked against current memberships each time.
6. **Account in the store header** appears where the bottom bar does not. It is the same link for everyone, so store pages do not depend on who is looking.

## Consequences

- An approved buyer with several businesses sees Retail on a new device until they choose. Showing one business's prices without asking would be the guess this removes.
- A lost answer followed by another business is a change to a checkout that was already saved, so the buyer is told about the first order (decision 0028).
- Not included: ordering for yourself while you have an active business, moving a saved order, and a different remembered business for each store.
