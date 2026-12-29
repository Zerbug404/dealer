---
name: design-system
description: DEALER design tokens, components and screen patterns. Use for any UI work, any new component, or any change to a screen's layout, styling or copy.
---

# DEALER design system

Sources of truth:

- Tokens: `docs/design/tokens.md`
- UI rules: `docs/rules/ui.md`
- Reference screens (quality benchmark, open them before building a primary screen): `docs/design/references/1-business-overview.png`, `2-product-management.png`, `3-storefront.png`, `4-cart-and-checkout.png`, `5-order-management.png`

## How to build UI

1. Use existing components in `src/ui/` first. A new component needs a reason in the pull request and goes into `src/ui/` with a catalogue entry.
2. Style only with the Tailwind theme generated from the tokens (`bg-surface`, `text-secondary`, `rounded-lg`, `p-4`...). No raw hex values, no arbitrary values like `w-[37px]` unless matching a token.
3. Build phone layout first for storefront and checkout, desktop first for the workspace; check both.
4. Build all four states: empty, loading skeleton, error with a retry, full.
5. Copy: short, specific, sentence case. Prefer verbs on buttons ("Confirm order", "Import products").

## Patterns from the reference screens

- **Workspace frame:** `brand-900` sidebar (264 px) with business switcher, nav in named groups with setup and help at the bottom (decision 0036), counts in `brand-600` pills, active item `brand-600` background with white text; white top bar with search (`/` or Ctrl+K), notification bell, user menu. Below 1,024 px the sidebar becomes a white bottom bar: Overview, Products, Orders (with the pending count) and More, which opens the full menu.
- **Stat cards:** icon in a `brand-50` square, label `text-secondary`, value `value` token, change in `brand-600` (up) or `danger` (down) with "vs previous 30 days". Hide change when there is no previous period.
- **Tables:** white card, header row `text-secondary` 13 px medium, rows 56 to 64 px tall with image thumb, name + secondary line; numbers right-aligned tabular; status badge; row menu; pagination bottom right.
- **Storefront (decision 0042):** one white bar with a mark and the search, and on computers Sign in and Cart; DEALER's word logo until the store's own logo scrolls away, then the store's logo with DEALER beside the search; below it, on home and About, the store's logo, name, type, town, pickup and delivery, WhatsApp and business pricing buttons (secondary); tabs Home, Products, About on computers; banner `rounded-xl`, on phones shown whole with its button text under the picture, never on it (decision 0047); category column on computers from 4 categories, sideways tiles and chips on phones; on phones and tablets a bottom bar with Home, Categories, Cart (with its count) and Account, left out during checkout; product cards with the whole photo centred on white, tag, name, brand, price block, all on rows shared by the cards beside them (`productGrid`), and one tinted action at the foot: "Add 24", then the quantity in the cart, or "Select options" (decision 0044). On the product page phones and tablets have one bar in place of the menu: price and Add, then the quantity and "View cart".
- **Price block:** price in `text` semibold; for approved buyers the list label badge and crossed-out retail in `text-secondary`. Guests see retail and, if the store has trade lists, one slim row, "Business pricing available" with "Request pricing", unless the seller turned it off. Never show trade prices to guests.
- **Cart and checkout (decision 0046):** steps Cart, Details, Review; form and "Your order" summary (tinted `brand-50`, with its lines and "Edit cart") side by side on computers; on phones and tablets one bar at the bottom with the total and the one primary action, instead of the store menu; "Send order on WhatsApp" with the WhatsApp icon; note that the order is saved first. While shopping on phones, a dark cart strip sits above the store menu.
- **Order panel:** right side panel on desktop, full page on phone; header with number (Geist Mono, copy button), date, channel, status badge; buyer card; tabs Items, Notes and activity, Customer; totals with tinted total row; footer actions only for the current status.

## Never

Gradients, glows, glass, emoji, stock illustrations, lorem ipsum, invented numbers, "coming soon" items, more than one primary button in a view, centred long text in the workspace.
