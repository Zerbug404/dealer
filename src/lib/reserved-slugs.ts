// Store addresses that businesses cannot take (docs/decisions/0003-store-addresses.md).
// Stores move to `/{slug}` at launch, so every top-level route must be listed here,
// together with words that could pass for DEALER itself. The same list is in
// db/migrations/0003_create_business.sql (app.reserved_slugs); a test keeps them equal.

export const reservedSlugs = [
  // Top-level routes, now and planned
  "w",
  "s",
  "o",
  "admin",
  "api",
  "auth",
  "sign-in",
  "sign-out",
  "sign-up",
  "dev",
  "terms",
  "privacy",
  // Next.js metadata routes
  "icon",
  "apple-icon",
  "opengraph-image",
  "twitter-image",
  "sitemap",
  "robots",
  "manifest",
  // Common pages and system paths
  "about",
  "account",
  "app",
  "assets",
  "billing",
  "blog",
  "careers",
  "checkout",
  "contact",
  "dashboard",
  "docs",
  "download",
  "help",
  "home",
  "images",
  "invite",
  "legal",
  "login",
  "logout",
  "mail",
  "new",
  "orders",
  "pricing",
  "public",
  "register",
  "security",
  "settings",
  "signin",
  "signup",
  "static",
  "status",
  "store",
  "stores",
  "support",
  "www",
  // The product itself (anything starting with "dealer" is refused too)
  "official",
  "staff",
  "team",
] as const;

const reservedSet: ReadonlySet<string> = new Set(reservedSlugs);

export function isReservedSlug(slug: string): boolean {
  return slug.startsWith("dealer") || reservedSet.has(slug);
}
