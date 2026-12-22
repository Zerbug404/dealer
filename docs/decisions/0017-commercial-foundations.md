# 0017 Commercial foundations for after the MVP

Date: 2026-12-22 · Status: direction agreed by the founder; design rules proposed. Nothing is built.

## Context

The MVP has no plans, subscriptions or feature flags (`docs/rules/modules.md`, rule 4), and that does not change here. DEALER will later charge businesses for selling. A few rules agreed now avoid expensive restructuring then. Prices, plans, discounts, free periods and payment providers are not decided, and this record does not describe them.

## Agreed direction

- Buying on DEALER stays free. Charging starts with selling businesses.
- A late subscription payment never stops a business reaching or exporting its existing data, orders and bills.
- No commercial feature is built before the MVP is accepted, and each one then needs its own approval.
- DEALER's own revenue is separate from the money merchants receive from their buyers.
- Commercial values (prices, dates, limits) are configurable. The behaviour that uses them stays in tested code. There is no rule engine.
- Commercial operations grow inside the existing platform admin area.

## Proposed design rules

1. DEALER's revenue gets its own module and tables. `bills` and `payments` stay merchant records and are never reused for it.
2. `businesses.status = 'suspended'` stays for abuse and security. It closes the workspace, so it is never used for late payment.
3. One agreement per business holds the terms it accepted, copied when agreed. A later change is a new version, not an edit. (Changed by [decision 0018](0018-buying-and-selling-in-one-business.md): one for buying and one for selling.)
4. How a business found DEALER, its relationship with DEALER and its payment terms are separate facts, not one status.
5. Code asks what a business may do, never which plan it is on. Checks run on the server.
6. Technical safety limits stay in code. Commercial limits are separate and never exceed them. Reaching one stops new additions and never removes existing data.
7. Money is integer cents with a currency code. Financial records are corrected by new entries with a reason, never edited or deleted.
8. Payment records do not depend on one provider.
9. Admin changes go through definer functions (decision 0013) and record who, when, why, and the values before and after. `audit_log` does not hold values today.
10. Anyone outside a business sees none of its products, trade prices, customers, orders or bills because of a commercial arrangement with DEALER.

## Consequences

- No code, table or dependency is added now.
- The first commercial ticket needs a spec, a deliberate change to rule 4 in `docs/rules/modules.md`, and approval for each migration.
- Commercial terms and negotiations are kept outside this repository.
