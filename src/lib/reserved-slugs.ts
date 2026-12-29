// Store addresses that businesses cannot take (docs/decisions/0003-store-addresses.md).
// Stores move to `/{slug}` at launch, so every top-level route must be listed here,
// together with words that could pass for DEALER itself. The same list is in
// app.reserved_slugs (migrations 0003, 0024 and 0033); a test keeps them equal.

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
  "beta",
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
  // Words that could be used to trick people into paying or signing in
  "payment",
  "payments",
  "pay",
  "verify",
  "verification",
  "password",
  "reset",
  "secure",
  "oauth",
  "trust",
  "safety",
  "abuse",
  "report",
  "administrator",
  "moderator",
  "system",
  "root",
  // Pages DEALER may add
  "search",
  "notifications",
  "marketplace",
  "jobs",
  "press",
  "faq",
  "features",
  "plans",
  "partners",
] as const;

/** The internal address of a business that only buys (app.create_buying_business). */
const isBuyingOnlyAddress = (slug: string) =>
  slug.startsWith("buyer-") && /^[0-9a-f]{16}$/.test(slug.slice("buyer-".length));

const reservedSet: ReadonlySet<string> = new Set(reservedSlugs);

export function isReservedSlug(slug: string): boolean {
  return (
    slug.startsWith("dealer") ||
    isBuyingOnlyAddress(slug) ||
    // Demo businesses and their pages (migration 0034).
    slug === "demo" ||
    slug.startsWith("demo-") ||
    reservedSet.has(slug)
  );
}
