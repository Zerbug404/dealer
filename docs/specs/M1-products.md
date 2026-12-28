# M1 Products and import

Weeks 3 to 5 · Status: in progress

## Goal

A business brings its whole catalogue into DEALER in minutes: it uploads its own Excel or CSV file, maps the columns, sees every problem before anything is saved, and imports 2 to 2,000+ products in one go. Running the same file again updates the products by SKU instead of creating copies. Products can then be found, edited one by one or in bulk, and exported back to Excel or CSV.

Products are built for what comes next: every variant has a Retail price now, and price lists (M3), stock (M2 storefront badges) and order lines (M4) attach to variants without reshaping the tables.

## User-facing scope

| Area | What works at the end of M1 |
| --- | --- |
| Products list | Totals (products, active, hidden, low stock, out of stock). Search by name, brand, SKU or barcode. Filters: category, status, stock. Table: image, name and brand, SKU (Geist Mono), category, stock, Retail price, status, row menu. 25, 50 or 100 rows per page. Phone: a card list with the same data. |
| Add and edit product | Side panel: name, description, category, brand, unit, pack size, minimum order quantity, tag, status (active, hidden), images (up to 8, first is the cover), and variants. A product without options has one variant; with options (up to 2, for example Size and Colour) each variant has its own SKU, barcode, Retail price, stock and low stock level. |
| Categories | List, add, rename, reorder, delete (products move to "No category"). Product counts. |
| Import | Wizard: (1) upload `.xlsx`, `.xls` saved as `.xlsx`, or `.csv` up to 10 MB and 5,000 rows; (2) map columns, with automatic matching of common headers and the last mapping remembered; (3) choose "Add new and update existing" or "Only update existing"; (4) preview with counts (new, updated, unchanged, errors) and the first 50 rows with errors explained; (5) import with progress; (6) summary with a downloadable error report (CSV of the failed rows with an Error column). |
| Image URLs | An Image URL column (one or more URLs separated by commas or spaces). After the products are saved, images are fetched and stored with progress; failures go into the error report and never block the products. |
| Bulk edit | Select rows (or all matching the filter): set category, set status, set Retail price, raise or lower Retail price by a percentage, delete with confirmation. |
| Export | Export the current filter as Excel or CSV, one row per variant, in the same columns the import accepts, so an export can be edited and imported back. |
| Overview | The setup checklist gains "Add your products" (done when the business has a product), linking to Import. |
| Navigation | Products appears in the sidebar and phone menu for owners and staff. |

Staff can do everything on this page; it is product work (glossary).

## Import rules

- **One row per variant.** Rows with the same Product name (or the same Group ID, when that column is mapped) and option values form one product. A row without options is a product with one variant.
- **SKU is the key.** SKUs are trimmed and compared case-insensitively, unique per business. A row whose SKU exists updates that variant and its product; a new SKU creates it. Rows without a SKU get one generated from the product name and option values (`TSHIRT-RED-L` style). The generated SKU is the same every time for the same name and options, so importing the same file again matches the same variants instead of creating copies. When the readable part cannot hold the whole name (Sinhala, Tamil or other letters outside A to Z, or a very long name), a short code made from the full name and options follows it. A generated SKU only updates a saved product with the same name and option values (letter case and spacing ignored); otherwise the row is an error asking for a SKU, so a row without a SKU never replaces another product. Two rows in one file that would generate the same SKU are errors on the later rows, asking for a SKU.
- **Duplicates inside the file** (the same SKU twice) are errors on the later rows.
- **Validation** (shared Zod schemas, also used by the product form): name required, up to 200 characters; Retail price required for new variants, a number of at most 2 decimals, 0 or more, read as LKR; stock a whole number or empty; pack size and minimum order quantity whole numbers of at least 1; status one of active or hidden (also accepts yes/no, true/false, 1/0); category created on the fly when it does not exist; unknown columns ignored.
- **Money** is parsed from text such as `Rs 1,250.50`, `1250.5` or `1,250` into integer cents with no floating point (`src/lib/money.ts`).
- **Nothing is saved until the preview is accepted.** Saving runs in batches of 250 rows, each batch in one transaction inside `withBusiness`; a batch that fails is reported and the rest continue. The import record keeps the totals.
- **Only update existing** skips rows with new SKUs and reports them as skipped, not errors.
- **Empty cells on update** leave the stored value as it is; they never clear it.

## Technical scope

1. **Tables (migration 0007, needs approval for dealer-dev):** `categories`, `products`, `product_variants`, `import_jobs`, as in the specification's data model, each with `business_id`, RLS, indexes starting with `business_id`, and `updated_at` triggers. `product_variants.sku` unique per business on `lower(sku)`. Money in `bigint` cents. Variant `options` as `jsonb` (`{"Size": "L"}`); products keep option names in order.
2. **Storage (migration 0008, needs approval):** a public `product-images` bucket (not public since 0032, decision 0041), `{business_id}/{product_id}/{uuid}.webp`, member-only writes through a definer check like logos. The browser resizes uploads to at most 1,600 px WebP.
3. **Module `catalog`:** `schema.ts`, `rules.ts` (SKU normalising, grouping rows into products, column auto-mapping, money and number parsing, validation), `queries.ts` (list with filters and totals, product by id, export rows), `actions.ts` (create, update, delete, bulk, import batch, image fetch batch), all inside `withBusiness`.
4. **Spreadsheet parsing in the browser** with ExcelJS (`.xlsx`) and Papa Parse (`.csv`), already in the planned stack. The server receives validated rows as JSON in batches, never the raw file, and validates again with the same schemas.
5. **Image URL fetching on the server** with guards: `https` on port 443 only; the host is resolved once, every address is checked against private, loopback, link-local and reserved ranges, and the request connects to that checked address (pinned, so DNS rebinding cannot swap it); redirects are followed by hand, at most 3, and every hop is checked the same way; 10 second timeout; the 10 MB limit is enforced while reading the stream, not after; content checked by its bytes (PNG, JPG, WebP, GIF), resized and stored as WebP. Up to 8 per product. Ticket 8 gets a `security-reviewer` pass. As built: DNS uses c-ares with a 2 second timeout inside the 10 seconds; links are fetched only for products without photos (so re-imports add none); each server instance downloads at most 2 links at once and 1 per business. For the M3 rate limiter: per-person and per-business limits on `addProductImageFromLinkAction`, a per-destination-host limit, and binding links to the saved import instead of taking any link from the browser.
6. **No background job service yet.** The browser drives batches and shows progress, which handles 5,000 rows comfortably. A background queue (Inngest) is added only when a real need appears (decision record).
7. **Extensible by design:** prices for other lists will live in `prices (variant_id, price_list_id)` in M3; import and export will add one column per price list then. Stock fields exist now; automatic stock changes are not in the MVP.

## Tickets (one pull request each)

1. Catalog tables, RLS, Drizzle schema, rules (money, SKU, options) and isolation tests (migration 0007).
2. Products list: totals, search, filters, pagination, empty and loading states; Products in navigation.
3. Product form side panel: create and edit with variants; delete.
4. Product images: bucket and upload in the form (migration 0008).
5. Categories page.
6. Import part 1: upload, parse, column mapping (remembered), validation preview and error report download.
7. Import part 2: saving in batches with create or update by SKU, progress, summary, import record.
8. Import part 3: image URLs fetched with progress and guards.
9. Bulk edit: select, set category, status or price, change price by percentage, delete.
10. Export to Excel and CSV; Overview checklist step; end-to-end tests with a 2,000-row sample file and axe checks.

## Acceptance criteria

- A 2,000-row sample catalogue (with variants, categories, image URLs and 20 deliberate errors) imports in under 2 minutes on staging; the preview lists exactly the 20 errors, and the error report contains exactly those rows.
- Importing the same file again (including its rows without a SKU) creates nothing new and reports every row as unchanged; changing prices in the file and importing again updates only those variants.
- An exported file imports back without changes.
- Bulk price changes round half up to the cent once per variant and never produce negative prices.
- Every new table, action and route has cross-business tests; a member of business A cannot read, update, import into or export from business B, including by guessing product ids, category ids or SKUs.
- Guests see no products yet (the storefront is M2), and no product data reaches signed-out pages.
- Every M1 screen has empty, loading, error and full states at 360 px and 1,440 px and passes axe with no serious issues.

## Needed from the founder for M1

- Approval before migrations 0007 and 0008 are applied to `dealer-dev`.
- Optional: a real supplier or HACTION product sheet, to tune automatic column matching.
