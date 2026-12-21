// Pure storefront rules (client-safe).

/** A WhatsApp click-to-chat link: https://wa.me/94771234567?text=... */
export function whatsappChatLink(number: string, message: string): string | null {
  const digits = number.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/** The greeting a buyer sends from the store's Contact on WhatsApp button. */
export function storeGreeting(storeName: string): string {
  return `Hello ${storeName}, I found your store on DEALER.`;
}

/** "1 product", "1,580 products". */
export function productCountLabel(total: number): string {
  return `${total.toLocaleString("en-US")} ${total === 1 ? "product" : "products"}`;
}

export const storeSorts = ["featured", "newest", "price_asc", "price_desc"] as const;
export type StoreSort = (typeof storeSorts)[number];
export const storeSortLabels: Record<StoreSort, string> = {
  featured: "Featured",
  newest: "Newest",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
};

export const storePageSize = 24;
/** The highest price a filter accepts, in rupees (matches the catalog's price limit). */
const maxFilterRupees = 1_000_000_000;

export type StoreProductQuery = {
  search: string;
  /** A category slug. */
  category: string | null;
  brand: string | null;
  /** Retail price bounds in cents. */
  minPrice: number | null;
  maxPrice: number | null;
  inStock: boolean;
  sort: StoreSort;
  page: number;
};

type Params = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  // Control characters (a NUL byte above all) are never part of a search, and
  // Postgres refuses NUL in text.
  return ((Array.isArray(value) ? value[0] : value) ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim();
}

// Lowercase letters and digits in groups joined by single hyphens.
const categorySlugPattern = /^[a-z0-9]+(?:[-][a-z0-9]+)*$/;

function rupeesToCents(value: string): number | null {
  if (!/^\d{1,10}$/.test(value)) return null;
  const rupees = Number(value);
  return rupees <= maxFilterRupees ? rupees * 100 : null;
}

/** Reads a store products URL. Anything invalid falls back to its default. */
export function parseStoreProductQuery(params: Params): StoreProductQuery {
  const category = first(params.category).toLowerCase();
  const sort = first(params.sort);
  const page = Number.parseInt(first(params.page), 10);
  let minPrice = rupeesToCents(first(params.min));
  let maxPrice = rupeesToCents(first(params.max));
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) {
    [minPrice, maxPrice] = [maxPrice, minPrice];
  }
  return {
    search: first(params.q).slice(0, 100),
    category: category.length <= 80 && categorySlugPattern.test(category) ? category : null,
    brand: first(params.brand).slice(0, 80) || null,
    minPrice,
    maxPrice,
    inStock: first(params.stock) === "in",
    sort: (storeSorts as readonly string[]).includes(sort) ? (sort as StoreSort) : "featured",
    page: Number.isSafeInteger(page) && page >= 1 && page <= 10_000 ? page : 1,
  };
}

/** The URL query for a store products page, leaving out defaults. */
export function storeProductSearch(query: Partial<StoreProductQuery>): string {
  const params = new URLSearchParams();
  if (query.search) params.set("q", query.search);
  if (query.category) params.set("category", query.category);
  if (query.brand) params.set("brand", query.brand);
  if (query.minPrice != null) params.set("min", String(Math.floor(query.minPrice / 100)));
  if (query.maxPrice != null) params.set("max", String(Math.floor(query.maxPrice / 100)));
  if (query.inStock) params.set("stock", "in");
  if (query.sort && query.sort !== "featured") params.set("sort", query.sort);
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** True when the query narrows the products (search or any filter). */
export function isFiltered(query: StoreProductQuery): boolean {
  return Boolean(
    query.search ||
    query.category ||
    query.brand ||
    query.minPrice !== null ||
    query.maxPrice !== null ||
    query.inStock,
  );
}
