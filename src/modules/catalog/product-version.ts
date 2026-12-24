import { createHash } from "node:crypto";
import type { EditableProduct } from "./products";
import type { ProductInput } from "./validation";

// The version of a product as its form sees it: a fingerprint of every value the
// form can change (decision 0029). It is worked out from the values, never from
// updated_at, which misses price changes and moves when a photo is added.

/** Everything the product form saves. A new form field must be added here. */
export type FormValues = Omit<EditableProduct, "id" | "images" | "version">;

const byKey = (record: Record<string, unknown>) =>
  Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

/** The values in one fixed order, so equal products always give equal text. */
function canonical(values: FormValues): string {
  return JSON.stringify([
    values.name,
    values.description,
    values.categoryId,
    values.brand,
    values.tag,
    values.unit,
    values.packSize,
    values.minOrderQty,
    values.status,
    values.featured,
    values.optionNames,
    values.variants.map((variant) => [
      variant.id,
      variant.sku,
      variant.barcode,
      byKey(variant.options),
      variant.retailPrice,
      variant.stockQty,
      variant.lowStockLevel,
      byKey(variant.prices),
    ]),
  ]);
}

export function productVersion(values: FormValues): string {
  return createHash("sha256").update(canonical(values)).digest("base64url");
}

/**
 * Whether saving `input` would leave the stored product as it is. True when a save
 * whose answer was lost is sent again; its new variants carry no id yet.
 */
export function alreadySaved(input: ProductInput, stored: FormValues): boolean {
  if (input.variants.length !== stored.variants.length) return false;
  return (
    canonical(stored) ===
    canonical({
      ...input,
      featured: input.featured ?? stored.featured,
      variants: input.variants.map((variant, index) => ({
        ...variant,
        id: variant.id ?? stored.variants[index]!.id,
        prices: variant.prices ?? stored.variants[index]!.prices,
      })),
    })
  );
}
