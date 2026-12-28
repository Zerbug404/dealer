# 0038 One page layout for the workspace

Date: 2026-12-28 · Status: built as release 3 of the quality plan the founder approved on 28 December. Each merge needs its own approval. No database change.

## Context

The seller pages were built one at a time. They had three widths, buttons in different places, two kinds of search bar, three kinds of table head and three kinds of tab row, so the page seemed to jump between menu items.

## Decision

1. **Every page is as wide as the frame.** The title is on the left and the page's buttons are on the right edge. On phones the buttons sit under the title and fill the row.
2. **One order:** header, tabs, search and filters, content. A page leaves out what it does not need.
3. **Lists and tables fill the page. Forms and settings keep a readable column** (`PageColumn`, 768 px) from the same left edge. A bill keeps its paper width.
4. **Tabs stay on one line.** Where they do not fit, they scroll sideways and start at the current one.
5. **Lists with pages end with the same line,** "Showing 1–25 of 60 orders", also when there is one page. Products keeps its count above the table, beside the tools for selected rows, and offers rows per page below.
6. **An empty state's link to another page is a secondary button.** Primary stays for creating something.

The parts are `page.tsx`, `table.tsx`, `pager.tsx`, `list-search.tsx` and `tab-nav.tsx` in `src/ui/`. A new workspace page starts from them.

## Consequences

- `app/admin` still draws its own headers, tabs and pager in the same style. It can move to these parts later.
- Customers is still a list of rows. Release 7 of the plan turns it into a table.
