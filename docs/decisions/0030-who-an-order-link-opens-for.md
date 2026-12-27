# 0030 Who an order link opens for

Date: 2026-12-24 · Status: plan approved by the founder. Each database change, merge and release needs its own approval.

## Decision

1. **The link shows a short view.** Store, order number, status, dates, products and quantities, and the first letter of the buyer's name. Amounts are in it only for an order at Retail prices without a discount.
2. **The full order, its bill and the PDF open for the buyer and the seller's team.**

   | Order | Who opens it in full |
   | --- | --- |
   | Guest | The browser that ordered, a browser where the order's WhatsApp number was entered, the seller's team |
   | Personal, placed while signed in | The signed-in person, a browser where the number was entered, the seller's team |
   | Placed for a business | Signed-in members of that business, the seller's team |
   | Its customer was deleted | The seller's team |

3. **The database decides and leaves out the rest.** `app.open_order` and `app.open_order_bill` return empty values, or no row, for what the caller may not see.
4. **A browser is recognised by a random secret** in a cookie that scripts cannot read, sent only to that order's address. `order_access` holds its SHA-256 hash: 90 days after ordering, 7 days after the number check, and at most 10 browsers for an order (the one that ordered stays, then the newest).
5. **The number check** allows 5 tries an hour and 15 a day for a link, counted before comparing. No guest needs an account.
6. **A seller's owner or staff can replace a link.** The old one then answers like an unknown link, everywhere. Buyers with an account find the order in Purchases. A checkout sent again (decision 0028) still says that the order was saved, without a link.
7. **While a seller is suspended**, the link alone says nothing about the order and offers only the way in. The buyer still opens the order, bill and PDF. The seller's team does not.

## How it is built

- Migration 0029 adds the table and functions. The functions with a browser's hash call the ones from 0028, so checkout rules stay in one place and the previous release keeps working on the new database.
- The limits use fixed windows (decision 0010), as every other limit does.
- `order_access` has no grants or policies: only definer functions reach it.

## Consequences

- Orders from before this release have no recognised browser. Their guests enter the number once.
- Someone who holds a link can use up its tries for a while. The ordering browser and signed-in people are not affected, and a replaced link starts a new count.
- After restoring a backup, links replaced since it was made must be replaced again (`docs/backups.md`).
