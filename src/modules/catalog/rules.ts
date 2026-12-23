// Pure catalog rules, shared by the product form, imports and exports.
import type { ProductStatus } from "./schema";

export const maxImagesPerProduct = 8;
export const maxOptionsPerProduct = 2;
export const maxSkuLength = 64;

/** A SKU as stored: trimmed, inner whitespace collapsed. */
export function normalizeSku(sku: string): string {
  return sku.trim().replace(/\s+/g, " ");
}

/** Key for comparing SKUs: they are unique per business regardless of letter case. */
export function skuKey(sku: string): string {
  return normalizeSku(sku).toLowerCase();
}

function slugPart(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** URL slug for a category or product name; falls back to "item" for names without letters or digits. */
export function slugify(name: string, maxLength = 80): string {
  return slugPart(name).slice(0, maxLength).replace(/-+$/, "") || "item";
}

const maxGeneratedSkuLength = maxSkuLength - 4;
const skuCodeLength = 8;

/** Letters, marks and digits a SKU cannot show, such as Sinhala or Tamil names. */
function hasLettersOutsideSku(text: string): boolean {
  return /[^\u0000-\u007f]/.test(
    text
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{M}\p{N}]/gu, ""),
  );
}

/**
 * A short code that is always the same for the same text (FNV-1a, 64 bit). It
 * tells names apart; it is not a secret.
 */
function textCode(text: string): string {
  let hash = BigInt("0xcbf29ce484222325");
  const prime = BigInt("0x100000001b3");
  for (const byte of new TextEncoder().encode(text)) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * prime);
  }
  return hash.toString(36).toUpperCase().padStart(skuCodeLength, "0").slice(-skuCodeLength);
}

/** Key for comparing product names: letter case and spacing do not matter. */
export function nameKey(name: string): string {
  return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * A readable SKU for a row that has none: the product name and option values,
 * for example "TSHIRT-CLASSIC-RED-L". It is the same every time for the same
 * name and options. When the readable part cannot hold the whole name (Sinhala
 * or Tamil letters, or a very long name), a code made from the full name follows
 * it, so two different products never share it only because of what was left out.
 */
export function generateSku(name: string, optionValues: string[] = []): string {
  const parts = [name, ...optionValues];
  const readable = parts
    .map((part) => slugPart(part).toUpperCase())
    .filter(Boolean)
    .join("-");
  if (
    readable &&
    readable.length <= maxGeneratedSkuLength &&
    !parts.some((part) => hasLettersOutsideSku(part))
  ) {
    return readable;
  }
  const start = readable.slice(0, maxGeneratedSkuLength - skuCodeLength - 1).replace(/-+$/, "");
  return `${start || "ITEM"}-${textCode(parts.map(nameKey).join("\u0000"))}`;
}

/** "Size: L, Colour: Red" for a variant, or "" for a product without options. */
export function variantLabel(optionNames: string[], options: Record<string, string>): string {
  return optionNames
    .filter((name) => options[name])
    .map((name) => `${name}: ${options[name]}`)
    .join(", ");
}

/** A whole number from a cell ("12", "1,200", 12); null when empty; NaN when invalid. */
export function parseWholeNumber(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined) return null;
  const text = String(input).trim().replace(/,/g, "");
  if (text === "") return null;
  return /^\d+$/.test(text) && text.length <= 9 ? Number(text) : Number.NaN;
}

const activeWords = new Set(["active", "yes", "y", "true", "1", "show", "shown", "visible"]);
const hiddenWords = new Set(["hidden", "no", "n", "false", "0", "hide", "draft", "inactive"]);

/** Product status from a cell; null when empty; undefined when not recognised. */
export function parseStatus(input: string | null | undefined): ProductStatus | null | undefined {
  const text = (input ?? "").trim().toLowerCase();
  if (text === "") return null;
  if (activeWords.has(text)) return "active";
  if (hiddenWords.has(text)) return "hidden";
  return undefined;
}

export type StockState = "untracked" | "in_stock" | "low" | "out";

/** Stock state of a variant. Stock is optional; without a number it is not tracked. */
export function stockState(stockQty: number | null, lowStockLevel: number | null): StockState {
  if (stockQty === null) return "untracked";
  if (stockQty === 0) return "out";
  if (lowStockLevel !== null && stockQty <= lowStockLevel) return "low";
  return "in_stock";
}

// Products list ------------------------------------------------------------------

export const productPageSizes = [25, 50, 100] as const;
export type ProductPageSize = (typeof productPageSizes)[number];
export const productStockFilters = ["in_stock", "low", "out", "untracked"] as const;
export type ProductStockFilter = (typeof productStockFilters)[number];

export type ProductListQuery = {
  search: string;
  /** A category id, "none" for products without a category, or null for all. */
  category: string | null;
  status: ProductStatus | null;
  stock: ProductStockFilter | null;
  /** A price list id: only products with an entered price in that list. */
  priceList: string | null;
  page: number;
  perPage: ProductPageSize;
};

const listStatuses: readonly string[] = ["active", "hidden"] satisfies ProductStatus[];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function firstValue(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/**
 * Reads the products list filters from a URL. Anything unknown falls back to the
 * default, so a hand-edited link never errors.
 */
export function parseProductListQuery(
  params: Record<string, string | string[] | undefined>,
): ProductListQuery {
  const category = firstValue(params.category);
  const status = firstValue(params.status);
  const stock = firstValue(params.stock);
  const priceList = firstValue(params.list);
  const page = Number.parseInt(firstValue(params.page), 10);
  const perPage = Number.parseInt(firstValue(params.per), 10);
  return {
    search: firstValue(params.q).slice(0, 100),
    category: category === "none" || uuidPattern.test(category) ? category.toLowerCase() : null,
    status: listStatuses.includes(status) ? (status as ProductStatus) : null,
    stock: (productStockFilters as readonly string[]).includes(stock)
      ? (stock as ProductStockFilter)
      : null,
    priceList: uuidPattern.test(priceList) ? priceList.toLowerCase() : null,
    page: Number.isSafeInteger(page) && page >= 1 && page <= 100_000 ? page : 1,
    perPage: (productPageSizes as readonly number[]).includes(perPage)
      ? (perPage as ProductPageSize)
      : 25,
  };
}

/** The URL query for a products list, leaving out defaults. */
export function productListSearch(query: Partial<ProductListQuery>): string {
  const params = new URLSearchParams();
  if (query.search) params.set("q", query.search);
  if (query.category) params.set("category", query.category);
  if (query.status) params.set("status", query.status);
  if (query.stock) params.set("stock", query.stock);
  if (query.priceList) params.set("list", query.priceList);
  if (query.perPage && query.perPage !== 25) params.set("per", String(query.perPage));
  if (query.page && query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Escapes % and _ so a search is matched literally by ILIKE. */
export function likePattern(search: string): string {
  return `%${search.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;
}

/** Which product panel the URL asks for: `?new=1` to add, `?edit={id}` to edit. */
export function productPanelParam(params: Record<string, string | string[] | undefined>): {
  isNew: boolean;
  edit: string | null;
} {
  const edit = firstValue(params.edit);
  return {
    isNew: firstValue(params.new) === "1",
    edit: uuidPattern.test(edit) ? edit.toLowerCase() : null,
  };
}

/** A percentage typed by a person ("10", "12.5", "12.5%"), with up to 2 decimals, or null. */
export function parsePercent(input: string): number | null {
  const match = /^(\d{1,4})(?:\.(\d{1,2}))?$/.exec(input.trim().replace(/\s*%$/, ""));
  if (!match) return null;
  return Number(`${match[1]}.${match[2] ?? "0"}`);
}

/** Largest product image file the server accepts (the bucket's limit too). */
export const maxImageBytes = 2 * 1024 * 1024;
