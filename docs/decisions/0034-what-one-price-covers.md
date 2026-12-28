# 0034 What one price covers

Date: 2026-12-27 · Status: plan approved by the founder on 2026-12-24. Each merge and release, and the database change, need their own approval.

## Context

Decision 0025 set the direction: a price is always for one unit, and the unit and the smallest order belong beside it. The store showed only an amount, sellers were never told what the price was for, and orders and bills did not keep the unit.

## Decision

1. **The words come from two small files.** `catalog/units.ts` names and counts units; `storefront/price-lines.ts` writes the lines beside a price. Every page uses them, so a product reads the same everywhere.
2. **The approved words:** "Rs 390 / piece", "Pack of 12: Rs 4,680", "Min 24 pieces: Rs 9,360", "24 pieces (2 packs) × Rs 390". A unit that is itself a pack, box, case or carton says "Sold in 6s".
3. **The minimum shown can really be bought.** A minimum of 10 in packs of 12 shows, and adds, 12. When the smallest order is one pack, only the pack line shows.
4. **Totals use the viewer's own price.** The page works them out from the one price it already has, so nothing new reaches a guest.
5. **Fewer left than the smallest order is "Low stock".** The exact number stays hidden.
6. **"Item" is "product" where it counts lines**, because a quantity now has its own unit.
7. **Orders and bills keep the unit** (migration 0031). An order line copies it from the product and a bill line copies it from the order, so later product changes alter neither, and nobody can edit it. Lines from before the release have none and show only the number, as they always did.
8. **A unit that changes during checkout stops the order.** The page sends the unit the buyer reviewed; if the product now has another, nothing is saved and the buyer checks it again. 6 boxes and 6 pieces at the same price would otherwise pass every other check.
9. **An order whose product now has another unit ignores the product's new minimum and pack size** when the seller edits it: a minimum of 10 pieces says nothing about 10 boxes.
10. **The order message counts units only when every line has the same one** ("1 product, 10 pieces"); otherwise it gives the number of products.

## Consequences

- The database change goes first. The app from before it keeps working: it sends no unit, so none is checked.

- Units stay free text. Only the suggested words are lower-cased, and a few short forms ("kg", "ml") take no plural.
- A new place that shows a price or a quantity must use these two files.
- Pieces inside a carton are separate work with their own database change.
