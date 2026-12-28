# 0019 Who a person acts for, and buying or selling

Date: 2026-12-23 · Status: direction agreed by the founder, for after the MVP is accepted. The first two parts of priority 1 are built: [decision 0033](0033-choosing-who-an-order-is-for.md).

## Context

One sign-in already covers selling, buying for a business and buying for oneself (decision 0018). The navigation does not make that clear, and some paths are missing. The MVP scope does not change.

## Decision

Two questions stay separate, under one account:

- **Who a person acts for:** themselves, or one of their businesses. This decides whose records they see and whom an order is for.
- **What they are doing:** buying or selling. This only decides which pages are in front of them.

Buying stays free, and no way to reach a buying page depends on a plan.

## Priorities

1. **After acceptance, before the relevant pilot users:** correct buyer and business selection at checkout; clear desktop access to personal purchases; a better landing page for buyers without a business; a grouped sidebar.
2. **Navigation experience:** remember the last authorized business; a personal option in the identity switcher; a collapsible sidebar with labels shown by default, accessible tooltips and responsive behaviour. The collapsible sidebar may join the first release if its effort and risk are low.
3. **Trade ecosystem:** switching between buying and selling, once buying has enough real pages; supplier discovery and trade access management; separate buying and selling permissions for teams; letting someone with an active business explicitly order for themselves.

## Design rules

1. The address of the page decides the business. The server checks membership and role on every request; hiding a menu item is never the protection.
2. Switching who or what changes no order, role, business or trade access.
3. A remembered business is a preference, never an authorization. It is checked against the person's current active memberships, and another is opened when it no longer matches.
4. Whether someone is buying or selling is not remembered. The page itself shows it.
5. Who an order is for is chosen before it is saved, and its prices are resolved again for that buyer. The order never moves afterwards.
6. A menu group with no pages for a person is not shown. A switch is added only when both sides have real pages.

## Gaps in today's code

- `pickBuyer` uses the remembered business, or the first by name. Checkout shows which one, but only a store's `/trade` page can change it, and stores without a trade list do not link there.
- Store pages link to the account only in the bottom bar, which is hidden on desktop.
- `/w` sends a person without a business to `/w/new`, and otherwise opens the first active business by name.
- `owner` and `staff` apply to the whole business, so buying and selling cannot have different permissions.

## Consequences

- No code, table or dependency is added now. Each release needs its own spec and approval.
- Tests to include: a remembered business the person has left; a person who is owner in one business and staff in another; switching leaves orders unchanged.
