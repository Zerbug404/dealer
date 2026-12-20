# 0001 Stack and hosting

Date: 2026-12-20 · Status: accepted (default adopted; founder asked for sensible defaults)

**Decision:** Next.js (App Router) and TypeScript; PostgreSQL, Auth (Google) and Storage on Supabase in Singapore (`ap-southeast-1`); hosting on Vercel; Drizzle for data access.

**Why:** one language end to end, server rendering for fast storefronts, managed services to keep operations near zero, and standard PostgreSQL so data can move later.

**Consequences:** running cost is free at first and grows with use; Supabase Auth ties sign-in to Supabase (acceptable; users are exportable). Development project: `dealer-dev`.
