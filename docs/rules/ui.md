# UI rules

Full tokens and components: `docs/design/tokens.md` and the `design-system` skill. Reference screens: `docs/design/references/`.

1. **No fake UI.** Every visible control works. Features that are not built are absent, not disabled or "coming soon". Every number shown comes from real stored data.
2. **Tokens only.** Colours, type sizes, spacing, radius and shadows come from tokens. Raw hex values or arbitrary Tailwind values fail review.
3. **One primary button per view.** Everything else is secondary or ghost. A small icon action repeated on every item (the cart button on product cards, the search submit) may use the accent fill.
4. **No gradients, glows, glass effects, emoji or decorative illustrations** in the interface. Imagery comes from products and store banners.
5. **Every screen has four states:** empty, loading (skeleton), error, and full. Design and build all four.
6. **Phone first for storefront and checkout** (360 px), then desktop. Workspace is designed for desktop first but must work fully on phones.
7. **Touch targets at least 44 px** on storefront and checkout. Inputs on phones use 16 px text.
8. **Money and counts use tabular figures** and are right-aligned in tables.
9. **Copy is short, specific, sentence case.** "Import products", not "Supercharge your catalog". No exclamation marks in system messages.
10. **Accessibility:** WCAG 2.2 AA. Keyboard reachable, visible focus ring, labelled inputs, sufficient contrast.
11. **Screenshots:** every UI pull request includes 360 px and 1,440 px screenshots of changed screens.
