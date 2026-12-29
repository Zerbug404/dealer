# Module rules

The app is one Next.js codebase with nine modules in `src/modules/`:

| Module | Owns tables |
| --- | --- |
| accounts | users, businesses, memberships, invitations |
| catalog | categories, products, product_variants, import_jobs |
| pricing | price_lists, prices, trade_access |
| storefront | (none; reads catalog and pricing through their functions) |
| orders | orders, order_items, order_activity |
| billing | bills, payments |
| analytics | analytics_events |
| admin | platform_admins, audit_log, admin_access_log, seller_invitations, beta_page, beta_registrations, beta_log (reached only by definer functions and triggers, decisions 0013, 0014, 0032 and 0044) |
| demo | demo_templates, demo_access (reached only by definer functions, decision 0045) |

Each module has the same shape:

- `schema.ts` - Drizzle tables it owns
- `queries.ts` - read functions other modules may call
- `actions.ts` - server actions (validated with Zod, wrapped in `withBusiness`)
- `rules.ts` - pure business rules, unit tested without a database
- `*.test.ts` - tests next to the code

Rules:

1. A module never imports another module's `schema.ts` or queries its tables. It calls that module's exported functions.
2. Business rules live in `rules.ts` as pure functions (price resolution, order transitions, totals). UI and actions call them; they never reimplement them.
3. No generic event bus, plugin system, rule engine or custom-field builder in the MVP. Add shared infrastructure only when a second real use appears.
4. No feature flags or plan tiers in the MVP.
5. New dependencies need a reason in the pull request.
