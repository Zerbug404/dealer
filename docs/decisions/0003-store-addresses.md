# 0003 Storefront addresses

Date: 2026-12-20 · Status: accepted

**Decision:** stores live at `/s/{slug}` during development and at `/{slug}` on the public domain at launch (via a rewrite), with reserved slugs that businesses cannot take. Subdomains and custom domains come later.

**Why:** no wildcard DNS or certificates, no cross-subdomain sign-in cookies, same shareable link.

**Consequences:** the slug list in `src/lib/reserved-slugs.ts` must include every top-level route.

**Update, 2026-12-22 (M6 ticket 9):** stores are served at `/{slug}`. The pages stay in `app/s/[store]`; `proxy.ts` rewrites the public address to them and sends page views of `/s/{slug}` to the public address with a 308. Build store links with `storePath()` from `src/lib/store-path.ts`. `revalidatePath` still takes the internal `/s/{slug}` path. A test checks that every top-level route is reserved.
