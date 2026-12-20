# 0003 Storefront addresses

Date: 2026-12-20 · Status: accepted

**Decision:** stores live at `/s/{slug}` during development and at `/{slug}` on the public domain at launch (via a rewrite), with reserved slugs that businesses cannot take. Subdomains and custom domains come later.

**Why:** no wildcard DNS or certificates, no cross-subdomain sign-in cookies, same shareable link.

**Consequences:** the slug list in `src/lib/reserved-slugs.ts` must include every top-level route.
