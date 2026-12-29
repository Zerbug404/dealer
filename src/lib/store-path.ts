// Store addresses (docs/decisions/0003-store-addresses.md). The public address is
// `/{slug}`; the pages live in app/s/[store] and proxy.ts connects the two.
// Client-safe: no database code here.
import { demoKind } from "./demo";
import { isReservedSlug } from "./reserved-slugs";

// Lowercase letters and digits in groups joined by single hyphens.
export const storeSlugPattern = /^[a-z0-9]+(?:[-][a-z0-9]+)*$/;

/** True when the slug could name a store (lowercase, at most 60 characters). */
export function isStoreSlug(slug: string): boolean {
  return slug.length <= 60 && storeSlugPattern.test(slug);
}

/** The public address of a store page: `storePath("acme", "/products")` is `/acme/products`. */
export function storePath(slug: string, page = ""): string {
  return `/${slug.toLowerCase()}${page}`;
}

/**
 * A store page's path as `storePath` writes it. While rendering on the server,
 * `usePathname()` can give the internal `/s/{slug}` path instead of the address in
 * the browser; compare this one so both sides agree.
 */
export function publicStorePath(pathname: string): string {
  return pathname.toLowerCase().replace(/^\/s\//, "/");
}

/** The product id when the path is a store's product page, at either address. */
export function storeProductId(pathname: string): string | undefined {
  return /^\/[^/]+\/products\/([0-9a-f-]{36})$/.exec(publicStorePath(pathname))?.[1];
}

export type StoreRoute = { kind: "rewrite" | "redirect"; pathname: string };

/**
 * What to do with a requested path: serve `/{slug}/...` from the store pages, send
 * `/s/{slug}/...` and capitals to the public address, or null for anything that is
 * not a store. Reserved words are never stores, so a store cannot hide a page.
 */
export function storeRoute(pathname: string): StoreRoute | null {
  const internal = pathname.startsWith("/s/");
  const [, first = "", rest = ""] =
    /^\/([^/]*)(.*)$/.exec(internal ? pathname.slice(2) : pathname) ?? [];
  const slug = first.toLowerCase();
  if (!isStoreSlug(slug) || (isReservedSlug(slug) && !demoKind(slug))) return null;
  if (internal || first !== slug) return { kind: "redirect", pathname: `/${slug}${rest}` };
  return { kind: "rewrite", pathname: `/s/${slug}${rest}` };
}
