# 0026 Storefront design direction and roadmap

Date: 2026-12-23 · Status: direction and roadmap agreed by the founder, for after the MVP is accepted. This is not approval to start building, and nothing is built. The founder authorizes each phase separately.

## Context

The founder asked for one coherent storefront design that works for groceries, electronics, homewares, tools and packaging, with the phone designed on its own. The research, gaps, pictures and feasibility are in [DEALER storefront: research, design and roadmap](https://claude.ai/artifact/LuwMcy1bogpwBLkWBKAae2). The approved reference is the [clickable design](https://claude.ai/artifact/8eiE6iHDWMo5Eb9vyKozyu).

This brings decisions 0021 (cards and cart), 0022 (branding), 0023 (search) and 0025 (prices, business pricing, filters and header) into one plan. Where they differ on the points below, this decision applies.

## Decision

1. **One frame for every store.** DEALER owns the bar, type, spacing, buttons, prices, cart and checkout. The merchant fills the frame.
2. **Phones have no row of tabs.** The bottom bar (Home, Categories, Cart, Account) does that job, and About opens from the store's logo and name.
3. **Search is built once, in the white DEALER bar**, in phase 1. It is not placed under the tabs first.
4. **Clear pack wording.** "Pack of 12" stays, except where the selling unit is itself a pack, box, case or carton. There it reads "Sold in 12s".
5. **Desktop category column** for stores with four or more categories. Other stores use the full width and keep the Categories tab.
6. **Sellers may choose** category rows, a brands row and whether products open as photos or a list. These extend the store settings and need no migration.
7. **Not shown:** verification ticks, quotes, saved suppliers, a notification bell, and bestseller or offer labels, because nothing real stands behind them.

## Conditions

1. Merchant customization is optional. A store that changes no settings still looks complete.
2. The buyer experience stays consistent across business categories.
3. Buying on DEALER stays free.
4. The work does not interrupt MVP development or acceptance.

## Order of work

| Phase | Contents | Migration |
| --- | --- | --- |
| 1. Easier to buy, before pilot buyers | DEALER bar with search, better matching, cards with unit, pack and minimum, category column, phone layout, cart strip, pinned checkout, unit on orders and bills | Small |
| 2. Faster to choose, during the pilot | Suggestions, option sheet, cart panel, filter sheet, Request business pricing, pieces in one carton | Small, twice |
| 3. The merchant's own store, during the pilot | Category rows, brands, photos or list, custom colour, typed banner headline | None |
| 4. Repeat buying, after the first pilot orders | Order again, order by SKU | None expected |
| 5. Scale, when numbers call for it | Search table with typo help, quantity discounts, banner crop | Yes |

Product sharing and link previews run beside phase 1. Banner preview comes before pilot sellers style their stores.

## Checks for each phase

1. **Real phones, Android first:** before phase 1 is built, using the clickable design, and again before each release.
2. **Speed:** LCP within 2.5 s, INP within 200 ms, CLS below 0.1, and the existing JavaScript limit.
3. **Accessibility:** WCAG 2.2 AA, including TalkBack, large text and keyboard only.
4. **Pricing security:** guests and unapproved buyers receive no trade price in pages, page data, search suggestions or link previews. Cross-business tests and a security review are required.

The devices and test steps are settled in each phase's spec.

## Consequences

- Each phase needs its own spec, tickets and approval.
- The clickable design is a reference for layout and behaviour, not production code. It uses sample data and photos from Amazon Berkeley Objects (CC BY 4.0).
