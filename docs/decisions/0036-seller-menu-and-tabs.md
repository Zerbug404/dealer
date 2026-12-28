# 0036 The seller menu and its tabs

Date: 2026-12-28 · Status: built as release 1 of the quality plan the founder approved on 28 December. Each merge needs its own approval. No database change.

## Context

The workspace menu was one flat list of 13 items in the order they were built. Buying sat between selling pages, and setup pages sat among daily work. Decision 0019 already asked for a grouped sidebar.

## Decision

1. **Named groups, daily work first.** Overview; Selling; Catalogue; Online store; Buying. Settings and "Help and feedback" (an email to support) sit at the bottom.
2. **A new item needs weekly use.** Anything else is a tab on the page it belongs to. No group grows past five items, and nothing unbuilt is listed.
3. **Pages about one subject are tabs of one page.** Customers holds Requests; Storefront holds Design and Checkout; Settings holds Business, Bills, Team and Notifications. Requests, Checkout and Team keep their old addresses, so saved links and links in sent emails still open.
4. **The menu is not a permission.** It lists what the person may open, and each page still checks the role itself. Staff rights do not change: they have no Settings, so Team stays in their menu.
5. **A business that only buys keeps its short list** without headings (decision 0032), with the help link below it.
6. **One component, separate menus.** `SidebarNav` in `src/ui/` draws any dark sidebar from data. The seller menu is `workspace-menu.ts`; Super Admin gets its own list.

## Consequences

- `workspace-menu.test.ts` states the whole menu for owners, staff and buying-only businesses.
- On computers a menu row is 40 px high instead of 44 px, so the groups fit. Phones keep 44 px.
