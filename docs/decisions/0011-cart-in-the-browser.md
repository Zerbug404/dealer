# 0011 The cart lives in the browser; the database prices the order

Date: 2026-12-21 · Status: accepted (M4)

## Context

Buyers fill a cart before they decide to order, most of them as guests. The build spec has no cart table, and a server-side cart for anonymous visitors would need cleanup jobs and would hold data nobody asked for. Prices depend on who is buying (M3), so whatever the browser holds cannot be trusted for money.

## Decision

- The cart is kept in `localStorage` per store (`dealer:cart:{storeId}`) and holds only variant ids and quantities. No prices, names or personal data.
- Cart and checkout pages read availability and prices on the server for the current viewer (the store read path plus `storePrices`), following the M3 rule that trade prices reach only the approved buyer.
- `app.submit_order` prices every line again inside the submit transaction, checks minimum order, pack size and availability, and compares its total with the total the buyer reviewed. A difference saves nothing and sends the buyer back to the review.

## Consequences

- No table, job or cookie for carts; a cart does not follow a person between devices. That can be added later for signed-in buyers without changing orders.
- Price resolution exists in TypeScript (`resolvePrices`) and in SQL (trade prices and submit). A test runs the same cases through both, so they cannot drift.
- A tampered cart can at worst fail to submit; it can never change a price.
