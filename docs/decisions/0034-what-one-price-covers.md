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

## Consequences

- Units stay free text. Only the suggested words are lower-cased, and a few short forms ("kg", "ml") take no plural.
- A new place that shows a price or a quantity must use these two files.
- Pieces inside a carton are separate work with their own database change.
