import { and, eq, inArray, sql } from "drizzle-orm";
import { changeByPercent, maxCents } from "@/lib/money";
import { withBusiness } from "@/lib/tenancy";
import { UnknownCategoryError } from "./products";
import { matchingProductIds } from "./queries";
import type { ProductListQuery } from "./rules";
import { categories, products, productVariants, type ProductStatus } from "./schema";

// Changing many products at once: the rows a person selected, or every product
// matching the list filters.

/** Most products one bulk change may touch. */
export const maxBulkProducts = 5_000;

export type BulkSelection =
  { kind: "ids"; ids: string[] } | { kind: "filter"; query: ProductListQuery };

export type BulkChange =
  | { kind: "category"; categoryId: string | null }
  | { kind: "status"; status: ProductStatus }
  | { kind: "featured"; featured: boolean }
  | { kind: "price"; cents: number }
  | { kind: "percent"; percent: number }
  | { kind: "delete" };

/** More products match than one bulk change may touch. */
export class TooManyProductsError extends Error {
  constructor(readonly limit: number) {
    super(`More than ${limit} products`);
    this.name = "TooManyProductsError";
  }
}

/** A percentage raise would take a price past the largest allowed amount. */
export class PriceTooHighError extends Error {
  constructor() {
    super("Price too high");
    this.name = "PriceTooHighError";
  }
}

/**
 * The new price for a percentage change. A priced variant never drops to free: a cut
 * stops at 1 cent.
 */
function percentPrice(cents: number, percent: number): number {
  const result = changeByPercent(cents, percent);
  if (result >= maxCents && cents < maxCents) throw new PriceTooHighError();
  return cents > 0 ? Math.max(result, 1) : result;
}

/**
 * Applies one change to the selected products of this business and returns how many
 * products it touched. Ids from other businesses are ignored, never changed.
 */
export function applyBulkChange(
  businessId: string,
  userId: string,
  selection: BulkSelection,
  change: BulkChange,
  limit = maxBulkProducts,
): Promise<{ products: number }> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const candidates =
      selection.kind === "ids"
        ? selection.ids
        : await matchingProductIds(tx, businessId, selection.query, limit + 1);
    if (candidates.length > limit) throw new TooManyProductsError(limit);
    if (candidates.length === 0) return { products: 0 };

    // Lock the rows, which also keeps only this business's products.
    const locked = await tx
      .select({ id: products.id })
      .from(products)
      .where(and(eq(products.businessId, businessId), inArray(products.id, candidates)))
      .orderBy(products.id) // one lock order for every bulk change, so two never deadlock
      .for("update");
    const ids = locked.map((row) => row.id);
    if (ids.length === 0) return { products: 0 };
    const mine = and(eq(products.businessId, businessId), inArray(products.id, ids));

    switch (change.kind) {
      case "category": {
        if (change.categoryId !== null) {
          const [category] = await tx
            .select({ id: categories.id })
            .from(categories)
            .where(
              and(eq(categories.businessId, businessId), eq(categories.id, change.categoryId)),
            );
          if (!category) throw new UnknownCategoryError();
        }
        await tx.update(products).set({ categoryId: change.categoryId }).where(mine);
        break;
      }
      case "status":
        await tx.update(products).set({ status: change.status }).where(mine);
        break;
      case "featured":
        await tx.update(products).set({ featured: change.featured }).where(mine);
        break;
      case "price":
        await tx
          .update(productVariants)
          .set({ retailPrice: change.cents })
          .where(
            and(
              eq(productVariants.businessId, businessId),
              inArray(productVariants.productId, ids),
            ),
          );
        break;
      case "percent": {
        const variants = await tx
          .select({ id: productVariants.id, price: productVariants.retailPrice })
          .from(productVariants)
          .where(
            and(
              eq(productVariants.businessId, businessId),
              inArray(productVariants.productId, ids),
            ),
          )
          .orderBy(productVariants.id)
          .for("update");
        const changed = variants
          .map((variant) => ({
            id: variant.id,
            price: percentPrice(variant.price, change.percent),
          }))
          .filter((variant, index) => variant.price !== variants[index]!.price);
        for (let start = 0; start < changed.length; start += 1_000) {
          const chunk = changed.slice(start, start + 1_000);
          // Ids come from the database and prices are whole cents, so the array text is safe.
          if (!chunk.every((item) => Number.isSafeInteger(item.price))) throw new RangeError();
          await tx.execute(sql`
            update product_variants v set retail_price = x.price
            from unnest(
              ${`{${chunk.map((item) => item.id).join(",")}}`}::uuid[],
              ${`{${chunk.map((item) => item.price).join(",")}}`}::bigint[]
            ) as x(id, price)
            where v.business_id = ${businessId}::uuid and v.id = x.id`);
        }
        break;
      }
      case "delete":
        await tx.delete(products).where(mine);
        break;
    }
    return { products: ids.length };
  });
}
