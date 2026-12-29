# 0042 One store bar, phone layout and category browsing

Date: 2026-12-28 · Status: built as release 4 of the quality plan. The founder approved the design on 28 December. The merge needs its own approval. No database change.

## Context

The store header took more than a quarter of a phone screen, named DEALER only in the footer, and kept search on the product list alone. Categories were a menu inside the filters.

## Decision

1. **One bar on every store page, with one search.** On arrival it shows DEALER's word logo. Once the store's own logo has scrolled away, the store's logo takes that place and DEALER stays beside the search: the word logo on computers, the symbol on phones. DEALER in the bar is not a link, so buyers are not led out of a store. Only opacity and position change, so nothing is laid out again, and people who ask for reduced motion see no movement.
2. **Phones:** delivery and pickup stand beside the store's name, the product count is left out, and the tabs are gone because the bottom bar has them. The store's name opens About.
3. **Categories:** a store with 4 or more gets a column with counts on computers, beside the home page and the product list, instead of the Categories tab. Phones get tiles that start with "View all" and chips above the product list. A category without its own photo borrows one from an active product.
4. **The search box and the filters are separate forms.** Filters keep the current search and category. A new search starts without filters. "Clear filters" keeps the search and the category.
5. **Back stays within the store.** Someone who opened an inner page from a link goes to the store's home, not to the page they came from. From checkout they go to the cart.
6. **Checkout** keeps only the way back and the two names.
7. **Large text:** below 320 px of room, which is a phone at 150% or more, the bar stops sticking, the search takes its own row, products stand one in a row, and buttons and the banner grow with their text.

## Consequences

- `StoreSummary` now carries the categories and the pickup and delivery facts for every store page. These are public. No price list, bank or contact detail was added.
- The words "Trade prices" stay until release 5, which renames them everywhere at once and adds the seller's switch.
- The footer (its own pull request) names the store first, with links to products, categories, About and delivery, and WhatsApp, then DEALER with its promise, legal links and the HACTION line. Checkout gets a compact version with only Terms and Privacy as links. DEALER's links open in a new tab, so a cart or typed details stay in view.
