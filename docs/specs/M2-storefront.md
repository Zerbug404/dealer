# M2 Storefront

Weeks 5 to 7 · Status: done

## Goal

A buyer who taps a store link in WhatsApp lands on a fast, polished store on their phone, finds a product by category or search in a few taps, and sees its price, options, minimum order and stock. The business controls how its store looks from the workspace, and the store starts counting visits and product views.

Guests see Retail prices only. Trade prices, the cart and checkout come in M3 and M4, so the storefront in M2 has no add-to-cart button, no "Trade prices available" link and no price list labels (no fake UI). The Contact on WhatsApp button works now.

## User-facing scope

| Area | What works at the end of M2 |
| --- | --- |
| Store address | `/s/{slug}` (decision 0003). A suspended or unknown store shows a neutral "This store is not available" page with no business details. |
| Store header | Logo, name, business type, city, product count (active products), Contact on WhatsApp (opens `wa.me/{number}` with a short greeting). Store navigation: Home, Products, Categories, About. |
| Home | Announcement bar (optional), banner slides (up to 6, optional, off by default), category tiles (categories with at least one active product), Featured products (products the business marks as featured), New arrivals (newest active products). The business turns each section on or off and orders them. Sections with nothing to show are left out. |
| Products and search | One page for all products, a category, or search results. Search by name, brand, category, option or SKU, words in any order (decision 0035). Filters: category, brand, price range, in stock. Sort: featured (shown as Best match during a search), newest, price low to high, price high to low. 24 per page with page links. Empty results say so and offer to clear filters. |
| Product card | Cover image (or a neutral placeholder), tag, name, brand, Retail price ("Rs 12,990", or "From Rs 12,990" when variants differ), "Out of stock" when every tracked variant is at zero. |
| Product page | Image gallery, name, brand, tag, variant picker (options as buttons; unavailable combinations disabled), Retail price for the chosen variant, minimum order quantity and pack size, stock status (In stock, Low stock, Out of stock; nothing when not tracked), description, Share on WhatsApp (opens WhatsApp with the product link). Link previews (Open Graph) show the product image, name and price. |
| About | Store description, business type, city, address when set, WhatsApp number, Contact on WhatsApp. |
| Storefront settings (workspace) | New `Storefront` page for owners: store description, accent colour (one of 6 curated colours that keep contrast), announcement text (up to 120 characters), banner slides (off by default; upload up to 6 images of up to 5 MB each, optimised on the server; each with optional alt text, an optional link with button text, and later an optional separate phone image; on, off, add, remove and reorder at any time; turning them off keeps them and leaves no space on the store; never needed to publish), home sections (on or off, order), and Featured on products (a switch in the product form and a bulk change). Preview link opens the store. |
| Analytics events | Visits and product views are recorded (no personal data, bots excluded). Nothing is shown yet; the Analytics page is M5. |
| Overview | The setup checklist gains "Style your store", done once the business has saved storefront settings, linking to Storefront. |

Staff can mark products as featured (product work) but cannot change storefront settings (glossary: settings are owner-only).

## Rules

- **Only active products of active stores** are visible. Hidden products, products of suspended businesses and categories with no active products never appear, not even in page data.
- **Prices are Retail only** in M2 and come from `product_variants.retail_price`. The storefront module never reads price lists or trade data (M3 adds them behind `resolvePrices`).
- **IDs in store URLs are never trusted.** A product id from `/s/{slug}/products/{id}` is looked up inside that store; a product of another store shows the store's own "Product not found" page.
- **No personal data in analytics.** Events hold business id, a random session id (a first-party cookie, 30 minutes sliding), kind (`visit`, `product_view`), product id and time. No IP addresses, user agents, names or phone numbers are stored. Requests with bot user agents, prefetches and the business's own members are not recorded.
- **Store pages are cached** and refreshed when the business changes products, categories or settings, so a link shared to a large WhatsApp group does not slow anything down. (As built they render per request; see technical scope 4.)
- **Accent colours** are a fixed set in the design tokens, each checked for 4.5:1 contrast on white and with white text. A store's accent colours its buttons, links and active states only; layout, type and spacing stay the same for every store.

## Technical scope

1. **Storefront read path (migration 0009, needs approval for dealer-dev):**
   - `app.current_store_id()`: security definer; returns the business id in `app.store_id` only when that business is active.
   - Narrow `select` policies for `dealer_app` on `categories` (with an active product), `products` (status active) and `product_variants` (of active products) that use `app.current_store_id()`, which is null whenever a business or user is set, so the two contexts never mix. The business is read through `app.store_profile()` (public fields only).
   - `withStore(slug, fn)` in `src/lib/tenancy.ts`: resolves the slug through a definer function that returns only active stores, opens a read-only transaction, sets `app.store_id`, runs `fn`. Storefront code reads the database only through it; analytics events are written only through `recordStoreEvent`.
   - `products.featured boolean not null default false` (with an update grant) and `businesses.settings jsonb not null default '{}'`, read through a Zod schema with defaults so old rows never break.
   - `analytics_events` (business_id, session_id, kind, product_id, occurred_at) with RLS: written only by the definer function `app.record_store_event()` (it checks the store and product and sets the id and time), read only by members (M5). Index on (business_id, occurred_at).
2. **Storage (migration 0010, needs approval):** a public `store-banners` bucket, `{business_id}/{uuid}.webp`, owner-only writes like logos, owners pick images up to 5 MB; the browser optimises them (at most 2,400 px) and the server takes up to 3 MB of optimised image, because Vercel refuses request bodies over 4.5 MB; what is stored is the server's WebP re-encode, at most 2 MB. The bucket policy allows 6 files per business; separate phone images need a higher limit (a new migration, with approval).
3. **Module `storefront`** (`queries.ts`, `rules.ts`, `actions.ts`): it owns no tables; it reads catalog data through new catalog functions that take a store context (`listStoreProducts`, `getStoreProduct`, `listStoreCategories`) and business settings through accounts. Filters and sort are pure functions in `rules.ts`.
4. **Caching:** store pages use Next.js cache components with tags per store (`store:{id}`), revalidated by catalog and settings actions. Search results with free text are not cached.
   *As built:* store pages render on each request instead. They already meet the speed budget on a 2,000-product store (largest paint about 1 s in CI), changes show at once, and from M3 prices depend on who is looking, so a shared cache would need splitting per buyer anyway. Caching is added only if traffic shows a need.
5. **Images** go through `next/image` with fixed sizes per slot so layout never shifts; the store-banners bucket is allowed as a remote pattern, and product photos come from `/images` (decision 0041).
6. **Speed budget:** on a throttled mid-range phone profile (4x CPU slowdown, fast 4G), home, products and product pages reach Largest Contentful Paint under 2.5 s, Cumulative Layout Shift under 0.1, and ship under 120 KB of JavaScript (compressed) beyond the framework. Checked in CI with Playwright and the browser's own performance entries on the seeded production build, so no new dependency is needed.
7. **Analytics recording:** a small route handler `POST /s/{slug}/events` called with `navigator.sendBeacon` after the page shows; it checks the store, the kind and the product id, and drops bots and members.

## Tickets (one pull request each)

1. Storefront read path, `withStore`, settings column, featured column, analytics table, isolation tests (migration 0009).
2. Store shell: header, navigation, unavailable and not-found pages, Contact on WhatsApp; accent colour tokens.
3. Products page: grid, product card, search, filters, sort, pagination; empty, loading and error states.
4. Product page: gallery, variant picker, price, stock, minimum order, Share on WhatsApp, Open Graph.
5. Home page: sections in order, category tiles, featured, new arrivals, announcement bar; About page.
6. Storefront settings page: description, accent, announcement, sections; Featured in the product form and bulk edit; cache revalidation.
7. Banner slides: bucket and upload (migration 0010) and the home banner.
8. Analytics events: session cookie, beacon route, bot and member filtering.
9. Speed and quality pass: image sizes, caching checks, speed budget check in CI, end-to-end tests at 360 px and 1,440 px, axe on every store page; Overview step "Style your store".

## Acceptance criteria

- The 2,000-product sample store (M1 acceptance file) browses on a throttled mid-range phone within the speed budget above.
- A guest sees exactly the active products and categories of that store; hidden products, other stores' products and suspended stores never appear, including by guessing product ids or slugs (cross-store tests on every query and route).
- No storefront response, including page data and Open Graph tags, contains anything but Retail prices.
- Changing a product, category or storefront setting shows on the store within a few seconds.
- For a scripted visit (home, a category, two product views), `analytics_events` holds exactly one visit and two product views for that session, nothing for a bot user agent, and nothing for a signed-in member.
- Every store page has empty, loading, error and full states at 360 px and 1,440 px, passes axe with no serious issues, has 44 px touch targets and 16 px inputs on phones.

## Needed from the founder for M2

- Approval before migrations 0009 and 0010 are applied to `dealer-dev`.
- Optional: the store description and banner images for HACTION's own store, to review the design with real content.

## Banner changes after review (2026-12-21)

The founder's agreed banner requirements were 6 optional banners, a 5 MB optimised upload limit, optional separate phone images and banner links. This spec first said up to 3 slides and a 2 MB upload; that was a drafting mismatch, not a technical constraint. Changes:

- Up to 6 banners, images up to 5 MB optimised before upload, and an optional link per banner (https web address or a path on this site, shown with the owner's button text). Done.
- Optional separate phone image per banner (shown below 640 px, at most 1,600 px wide). It needs the store-banners bucket policy to allow more than 6 files per business (6 banners plus 6 phone images), so migration 0011 raises the limit to 14 and the feature ships once the founder approves applying it. That migration also leaves spare room: today the policy allows exactly 6 files, so a leftover file from a failed delete can block the sixth upload until it is cleared (after 10 minutes).
- Banner links are not tracked as analytics events; the analytics events list is fixed (glossary) and a banner click event can be added when needed.
