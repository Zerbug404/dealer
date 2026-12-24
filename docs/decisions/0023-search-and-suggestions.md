# 0023 Product search and suggestions

Date: 2026-12-23 · Status: direction agreed by the founder, for after the MVP is accepted. This is not approval to start building, and nothing is built.

## Context

The founder asked for product suggestions while typing, in stores and in the workspace. The reasoning, sketches and measurements are in [Predictive search and product discovery: assessment](https://claude.ai/artifact/2KbciwfMYoWfoLCvAtsikk). Today both searches match the typed text as one piece, so "clock wall" or "orient clock" finds nothing. Neither looks at option values or categories, and a store ignores barcodes. The workspace already suggests while typing; stores do not. A store's search box is only on its Products page, not on its home page.

## Decision

1. **Better matching comes before suggestions.** Every typed word must match, in any order.
2. **Search stays in PostgreSQL**, inside the isolation rules. No outside search service.
3. **The same matching rules serve stores and the workspace.** Only Enter differs: a store shows all results unless a row is selected; the workspace opens the first result.
4. **Typing mistakes are corrected only when nothing matches**, and the buyer is told. SKUs and barcodes are never corrected.

5. **Every store home page shows an open search box**, not only an icon, on desktop and phones. It is not a section that sellers can turn off. (Asked for by the founder on 23 December 2026. The placement below is proposed.)

## Design rules

1. The server decides prices. Guests and buyers without access receive Retail only; trade prices are not in the response at all. Approved buyers get theirs from the same function as the product page.
2. Suggestions are never cached by shared caches or indexed, and are limited per visit and per store without storing IP addresses. When they fail, the normal search still works.
3. The word list for corrections holds words from visible products only, so it cannot reveal a hidden one.
4. **A trigram index does not help.** Under row-level security PostgreSQL does not use it for `like` and `ilike`, because those operators are not leakproof (tested). One compact search row per product is fast without it.
5. Barcodes match only when complete in a store.
6. At most eight rows, from two typed characters. Suggestions keep updating while a Sinhala, Tamil or predictive keyboard is composing a word.
7. No popular searches until real searches are recorded, and then without phone numbers or emails.

## Order of work

1. After acceptance, before the first pilot buyers: words in any order, option values, category, full barcode, SKUs without hyphens, extra spaces and Unicode forms, best match first. The existing search box also goes on the store home page, under the tabs and above the announcement and banner; it opens the Products page with the results.
2. Suggestions on desktop and a phone search screen, built together with the planned store header, which moves the one search box onto every store page except checkout; photos, prices and "View all" in the workspace.
3. When a store nears 10,000 products or buyers often misspell: the search table and word list.
4. When pilot sellers ask: searches that found nothing, synonyms, names in other languages.

## Consequences

- Steps 1 and 2 need no migration. On a local database, better matching took about 40 ms for 3,000 products and 290 ms for 20,000.
- Step 3 needs a migration, cross-business tests and a security review. The search row is updated in the same transaction as the product; it took 4 ms and 13 ms at those sizes.
- Each step needs its own spec and approval.
