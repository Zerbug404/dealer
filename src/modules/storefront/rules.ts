// Pure storefront rules (client-safe).
import { whatsappUrl } from "@/lib/demo";
import { formatMoney } from "@/lib/money";

/** A WhatsApp click-to-chat link: https://wa.me/94771234567?text=... */
export function whatsappChatLink(number: string, message: string): string | null {
  const digits = number.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  return whatsappUrl(digits, message);
}

/** The greeting a buyer sends from the store's Contact on WhatsApp button. */
export function storeGreeting(storeName: string): string {
  return `Hello ${storeName}, I found your store on DEALER.`;
}

/** "1 product", "1,580 products". */
export function productCountLabel(total: number): string {
  return `${total.toLocaleString("en-US")} ${total === 1 ? "product" : "products"}`;
}

type DeliveryOffer = {
  delivery: boolean;
  /** Cents. */
  deliveryFee: number;
  freeDeliveryOver: number | null;
};

/** "Delivery Rs 350, free over Rs 25,000", or null when the store does not deliver. */
export function deliveryLabel({
  delivery,
  deliveryFee,
  freeDeliveryOver,
}: DeliveryOffer): string | null {
  if (!delivery) return null;
  if (deliveryFee === 0 || freeDeliveryOver === 0) return "Free delivery";
  // "Rs" never splits from its number at the end of a line.
  const money = (cents: number) => formatMoney(cents).replace(" ", "\u00a0");
  const fee = `Delivery ${money(deliveryFee)}`;
  return freeDeliveryOver === null ? fee : `${fee}, free over ${money(freeDeliveryOver)}`;
}

/** Computers list the categories beside the products once a store has this many. */
export function hasCategoryColumn(categoryCount: number): boolean {
  return categoryCount >= 4;
}

/** What a store page says about business pricing to the person looking; null says nothing. */
export type PricingOffer = "invite" | "requested" | "approved";

/**
 * An approved or waiting buyer always sees where they stand. Everyone else is invited only
 * while the store has a price list besides Retail and its owner keeps the invitation on.
 */
export function pricingOffer(
  store: { offersTrade: boolean; asks: boolean },
  status: "requested" | "approved" | "declined" | "revoked" | null,
): PricingOffer | null {
  if (status === "requested" || status === "approved") return status;
  return store.offersTrade && store.asks ? "invite" : null;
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

type StockFields = { stockQty: number | null; lowStockLevel: number | null };
export type StockStatus = "in_stock" | "low_stock" | "out_of_stock";
export const stockStatusLabels: Record<StockStatus, string> = {
  in_stock: "In stock",
  low_stock: "Low stock",
  out_of_stock: "Out of stock",
};

/**
 * Stock status of one variant, or null when the business does not track its stock. Fewer left
 * than the smallest order is low stock: the buyer may still ask, and the seller decides.
 */
export function stockStatus(
  { stockQty, lowStockLevel }: StockFields,
  smallestOrder: number,
): StockStatus | null {
  if (stockQty === null) return null;
  if (stockQty <= 0) return "out_of_stock";
  if (stockQty < smallestOrder) return "low_stock";
  if (lowStockLevel !== null && stockQty <= lowStockLevel) return "low_stock";
  return "in_stock";
}

type PickableVariant = { options: Record<string, string> };

/** Each option's values in the order they first appear across the variants. */
export function optionValues(optionNames: string[], variants: PickableVariant[]): string[][] {
  return optionNames.map((name) => [
    ...new Set(variants.map((variant) => variant.options[name] ?? "").filter(Boolean)),
  ]);
}

/** The variant whose options equal the selection, if any. */
export function findVariant<T extends PickableVariant>(
  optionNames: string[],
  variants: T[],
  selection: Record<string, string>,
): T | null {
  return (
    variants.find((variant) =>
      optionNames.every((name) => (variant.options[name] ?? "") === (selection[name] ?? "")),
    ) ?? null
  );
}

/**
 * Whether choosing `value` for `option` keeps a real variant, given the other
 * options already chosen. Values that lead nowhere are shown disabled.
 */
export function isOptionAvailable(
  optionNames: string[],
  variants: PickableVariant[],
  selection: Record<string, string>,
  option: string,
  value: string,
): boolean {
  return variants.some((variant) =>
    optionNames.every((name) =>
      name === option
        ? variant.options[name] === value
        : !selection[name] || variant.options[name] === selection[name],
    ),
  );
}

/**
 * Whether every variant behind `value` is out of stock, given what is chosen in the options
 * before it: "Red" only when no red one is left, "M" when it is sold out in the chosen colour.
 */
export function isValueSoldOut(
  optionNames: string[],
  variants: (PickableVariant & { stock: StockStatus | null })[],
  selection: Record<string, string>,
  option: string,
  value: string,
): boolean {
  const before = optionNames.slice(0, optionNames.indexOf(option));
  const behind = variants.filter(
    (variant) =>
      variant.options[option] === value &&
      before.every((name) => !selection[name] || variant.options[name] === selection[name]),
  );
  return behind.length > 0 && behind.every((variant) => variant.stock === "out_of_stock");
}

/**
 * The selection after choosing `value` for `option`. When the other choices no
 * longer fit, they move to the first variant that has this value.
 */
export function chooseOption<T extends PickableVariant>(
  optionNames: string[],
  variants: T[],
  selection: Record<string, string>,
  option: string,
  value: string,
): Record<string, string> {
  const next = { ...selection, [option]: value };
  if (findVariant(optionNames, variants, next)) return next;
  const fallback = variants.find((variant) => variant.options[option] === value);
  return fallback ? { ...fallback.options } : next;
}

/** A WhatsApp share link (no number) carrying the product name and its link. */
export function whatsappShareLink(productName: string, url: string, demo = false): string {
  return whatsappUrl(null, `${productName}\n${url}`, demo);
}

// Analytics recording (M2 ticket 8). No personal data: the user agent is only
// tested here and never stored.
const botPattern =
  /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|telegram|headless|lighthouse|curl|wget|python|axios|node-fetch|go-http|java\/|okhttp|httpclient|scrapy/i;

/** True for crawlers, link-preview fetchers, scripts and an empty user agent. */
export function isBotUserAgent(userAgent: string | null): boolean {
  if (!userAgent || userAgent.trim().length < 10) return true;
  return botPattern.test(userAgent);
}

/** How long a visit lasts without activity: 30 minutes, sliding. */
export const storeSessionSeconds = 30 * 60;
export const storeSessionCookie = "dealer_store_session";

/** A page shown (with its product on a product page), or a product added to the cart. */
export type StoreBeacon =
  | { event: "page"; productId: string | null }
  | { event: "add_to_cart"; productId: string }
  | { event: "checkout_started"; productId: null };

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads a beacon body: `{}` for a page, `{ "productId": "…" }` for a product page,
 * `{ "event": "add_to_cart", "productId": "…" }` for an add to cart, and
 * `{ "event": "checkout_started" }` when checkout opens.
 */
export function parseStoreBeacon(body: unknown): StoreBeacon | null {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return null;
  const { productId, event } = body as { productId?: unknown; event?: unknown };
  const id =
    productId === undefined || productId === null
      ? null
      : typeof productId === "string" && uuid.test(productId)
        ? productId.toLowerCase()
        : undefined;
  if (id === undefined) return null;
  if (event === undefined) return { event: "page", productId: id };
  if (event === "add_to_cart" && id !== null) return { event: "add_to_cart", productId: id };
  if (event === "checkout_started" && id === null) return { event, productId: null };
  return null;
}

/** A session id from the cookie when it is a valid uuid, else null. */
export function readStoreSession(value: string | undefined): string | null {
  return value && uuid.test(value) ? value.toLowerCase() : null;
}

/** Keeps a number with the short unit after it, so "1 kg" never breaks over two lines. */
export function keepMeasures(name: string): string {
  return name.replace(/(\d) (?=[a-z]{1,3}(?![a-z]))/gi, "$1\u00a0");
}
