# 0020 Product entry, global categories and AI access

Date: 2026-12-23 · Status: direction agreed by the founder, for after the MVP is accepted. This is not approval to start building, and nothing is built.

## Context

The founder asked for one assessment of product management, category standards and future access for AI assistants (MCP). Today:

- The product form and the import check and save products through separate code (`saveProduct`, `planImportBatch`). Their rules have started to differ.
- Categories are one flat list per business, with no meaning shared between businesses.
- `saveProduct` replaces the whole product, so the later of two people editing wins silently.
- There is no record of who changed a product, price or stock number.

## Decision

1. **One product check and one product save**, as functions of the `catalog` module. The form, the import and any AI tool call them; none has its own rules. The check returns errors, warnings, missing details and possible duplicates, and saves nothing. The save changes only the fields it is given and refuses an outdated version. No command bus, event system or rule engine.
2. **Store categories stay, and DEALER categories are added beside them.** A store category may link to one DEALER category; a product may carry its own link when its store category is mixed. The seller sees one category field.
3. **Shopify's Standard Product Taxonomy (MIT licence) is the likely starting point for DEALER categories**, cut down to the target industries, with DEALER's own permanent codes and the source code recorded. Names are kept in English, Sinhala and Tamil under one code. Google and GS1 codes are only optional mappings. New source releases are reviewed by hand.
4. **AI assistants prepare, people confirm.** The first release creates drafts only, approved on a DEALER page. A server cannot verify that a person said yes in a chat.

5. **The product form stays minimal.** Quick add asks for the few fields every product needs. Advanced fields appear only when wanted. Categories are searchable, can be created in place, and close matches are offered first to prevent duplicates.
6. **Prices, units, packs and minimum orders are shown as a buyer will see them**, worked out by the same rules the store uses.

## Design rules

1. A DEALER category code never changes or gets deleted. Renaming keeps the old name as an alias, merging points to the new category, retiring hides it from new choices. Every change is audited and goes through the admin definer functions (decision 0013).
2. DEALER category tables are shared, so they need a listed exception to tenancy rule 1: readable by all, writable only by the admin functions. Requests for new categories carry `business_id` and follow the normal rules.
3. An AI connection is DEALER's own record of person, business, client, permissions and expiry. It is checked with membership and role on every call, inside `withBusiness()`. Scopes from the sign-in provider are not enough, and removing the connection or the member ends access at once.
4. A draft is confirmed once, for one exact version. Repeating the call returns the first result.
5. Prices, stock and important specifications come from the seller or stay empty. A draft shows what the seller said, what was suggested and what is unknown.
6. Price lists, trade access, team, settings and admin are never offered to assistants. Large price changes and deletions are always confirmed in DEALER.
7. Bulk drafting, when it comes, makes many ordinary drafts in one group. The seller can approve the ready ones together; drafts with errors, missing prices or possible duplicates stay behind for a person. Approving the group again never creates a product twice, and each product keeps its own history entry. It is designed with the draft table in step 2, so files and assistants share it.
8. Before the sign-in provider issues tokens to assistants, the website, file storage and admin must refuse those tokens.

## Order of work

1. Faster product entry: quick add, category search and creation in the form, photos while adding, clearer units and packs, a fuller import check.
2. Shared check and save, product versions, activity record, drafts, then bulk drafts from a file with group review.
3. DEALER categories, before any search across stores.
4. AI drafts. This needs step 2, not step 3.
5. Confirming in the chat, bulk drafts from assistants, and bulk price and stock changes.

## Known gap in today's code

`saveProduct` writes every field from the form. If the form was opened before a price was changed elsewhere (another person, another tab, a bulk change or an import), saving it puts the old price back without a warning. Orders already placed are safe because they copy their prices. It should be fixed before the first pilot: the form sends back what it loaded, and the save is refused when the product has changed since. That needs no migration, and does not wait for step 2.

## Consequences

- No code, table or dependency is added now, and no foundation is needed early: every later table or column is an addition.
- Each step needs its own spec, approval and cross-business tests. MCP and sign-in standards must be checked again when step 4 starts.
