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

/**
 * A readable SKU for a row that has none: the product name and option values,
 * for example "TSHIRT-CLASSIC-RED-L". Callers add a suffix when it is taken.
 */
export function generateSku(name: string, optionValues: string[] = []): string {
  const parts = [name, ...optionValues].map((part) => slugPart(part).toUpperCase());
  const sku = parts
    .filter(Boolean)
    .join("-")
    .slice(0, maxSkuLength - 4);
  return sku.replace(/-+$/, "") || "ITEM";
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
