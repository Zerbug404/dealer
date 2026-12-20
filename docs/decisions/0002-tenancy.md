# 0002 Multi-tenancy

Date: 2026-12-20 · Status: accepted

**Decision:** one shared database. Every business-owned row has `business_id`. Row-level security enforces it, with `app.business_id` set per transaction by `withBusiness()`. Cross-business tests run on every change.

**Why:** simplest model that scales to thousands of businesses, with a database-level guard behind the application check.

**Consequences:** every table, query and route must follow `docs/rules/tenancy.md`. Moving a very large customer to its own database later is possible but not planned.
