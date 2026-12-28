# 0035 How a store search matches products

Date: 2026-12-28 · Status: approved to build by the founder on 28 December (release 2 of the quality plan). The merge and release need their own approval. No database change.

## Context

A store search matched the typed text as one piece, so "clock wall" did not find "Wall clock" and "CLK01" did not find "CLK-01". The direction agreed on 23 December is better matching first and suggestions later.

## Decision

1. **Every typed word must match, in any order.** Each may be in the name, brand, category, SKU or an option value (Navy, XL). The words may belong to different variants of one product. Only the first 12 different words count.
2. **SKUs match without their marks** (hyphen, underscore, dot, slash, space), from three characters. Shorter pieces match a SKU only as it is written.
3. **A barcode matches only when complete**, so a store cannot be searched for partial barcodes.
4. **Best match first.** An exact SKU or barcode comes first, then products with every word in the name, then the rest. This applies to the default order, which is named "Best match" during a search. Newest and price orders stay as chosen.
5. **Everyone finds the same products.** An approved buyer's search uses the guest search, then prices the results with `app.trade_prices`, which checks access itself. Prices never take part in the matching. Browsing without a search still uses `app.trade_catalog_page`, whose own search text is no longer used by the store.

## Consequences

- No migration. On a local database with 5,000 products and 15,000 variants a search takes about 0.3 s, and 0.6 s for an approved buyer who also sorts or filters by price, which needs the price of every match. In the minute after a very large import, before Postgres has counted the new rows, that last case took about 4 s.
- Not included: suggestions while typing, spelling corrections, a search box on the store home page, a request limit for searches, and the same matching in the workspace.
