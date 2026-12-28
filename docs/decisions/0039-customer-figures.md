# 0039 What each customer ordered

Date: 2026-12-28 · Status: built as release 7 of the quality plan the founder approved on 28 December. The merge needs its own approval. No database change.

## Context

The Customers page showed a trade customer's price list and approval date, but not what they bought.

## Decision

1. **Trade customers, Guests, and Declined and revoked are tables with the same three figures:** orders, confirmed total and last order. Below 1,024 px each row becomes a block with the same figures.
2. **Orders counts every order they sent.** The confirmed total adds up confirmed and completed orders only, like Sales on the Overview, so an order that was declined, cancelled or not answered yet never looks like money.
3. **The orders module gives the figures** (`figuresByBuyer`, `listOrderCustomers`), and the page joins them to the trade customers of the pricing module. Neither module reads the other's tables.
4. **Owners only, as before.** Staff have no Customers page, and the functions refuse them too.
5. **Revoke asks in a dialog,** because a table row has no room for the question.
6. **Requests stays a list.** Each request has a message to read and an answer to give.
