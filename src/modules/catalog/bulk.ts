import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { changePriceByPercent } from "@/lib/money";
import { withBusiness } from "@/lib/tenancy";
import { planListPrices, writeListPrices } from "@/modules/pricing/bulk-prices";
import { UnknownCategoryError } from "./products";
import { matchingProductIds } from "./queries";
import { variantLabel, type ProductListQuery } from "./rules";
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
  | { kind: "listPrice"; listId: string; cents: number }
  | { kind: "listPercent"; listId: string; percent: number }
  | { kind: "delete" };

/** A change to one price list's prices, which is previewed before it is applied. */
export type ListBulkChange = Extract<BulkChange, { kind: "listPrice" | "listPercent" }>;

/** How many prices a list change touches, and the first few changes. */
export type ListChangePreview = {
  products: number;
  prices: number;
  sample: { product: string; variant: string; from: number; to: number }[];
};

/** Changes shown in a preview. */
export const previewSize = 5;

/** More products match than one bulk change may touch. */
export class TooManyProductsError extends Error {
  constructor(readonly limit: number) {
    super(`More than ${limit} products`);
    this.name = "TooManyProductsError";
  }
}

/**
 * The selected products of this business, in id order. Ids from other businesses
 * are dropped. With `lock`, the rows stay locked until the transaction ends.
 */
async function selectedProducts(
  tx: Transaction,
  businessId: string,
  selection: BulkSelection,
  limit: number,
  lock: boolean,
): Promise<string[]> {
  const candidates =
    selection.kind === "ids"
      ? selection.ids
      : await matchingProductIds(tx, businessId, selection.query, limit + 1);
  if (candidates.length > limit) throw new TooManyProductsError(limit);
  if (candidates.length === 0) return [];
  const query = tx
    .select({ id: products.id })
    .from(products)
    .where(and(eq(products.businessId, businessId), inArray(products.id, candidates)))
    .orderBy(products.id); // one lock order for every bulk change, so two never deadlock
  const rows = lock ? await query.for("update") : await query;
  return rows.map((row) => row.id);
}

/**
 * The variants of these products, ordered as a person reads the list. Two reads instead
 * of a join: right after a large import, Postgres thinks there are few products and
 * joins by comparing each with every variant (store-speed.test.ts).
 */
async function variantsOf(tx: Transaction, businessId: string, productIds: string[]) {
  const items = await tx
    .select({ id: products.id, name: products.name, optionNames: products.optionNames })
    .from(products)
    .where(and(eq(products.businessId, businessId), inArray(products.id, productIds)))
    .orderBy(asc(sql`lower(${products.name})`), asc(products.id));
  const variants = await tx
    .select({
      id: productVariants.id,
      productId: productVariants.productId,
      retailPrice: productVariants.retailPrice,
      options: productVariants.options,
    })
    .from(productVariants)
    .where(
      and(
        eq(productVariants.businessId, businessId),
        inArray(productVariants.productId, productIds),
      ),
    )
    .orderBy(asc(productVariants.position), asc(productVariants.id));
  const byProduct = Map.groupBy(variants, (variant) => variant.productId);
  return items.flatMap(({ id, name, optionNames }) =>
    (byProduct.get(id) ?? []).map((variant) => ({ ...variant, product: name, optionNames })),
  );
}

function listChange(change: ListBulkChange) {
  return change.kind === "listPrice"
    ? { kind: "set" as const, cents: change.cents }
    : { kind: "percent" as const, percent: change.percent };
}

/**
 * Shows what a list price change would do to the selected products, without
 * saving anything.
 */
export function previewListChange(
  businessId: string,
  userId: string,
  selection: BulkSelection,
  change: ListBulkChange,
  limit = maxBulkProducts,
): Promise<ListChangePreview> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const ids = await selectedProducts(tx, businessId, selection, limit, false);
    const variants = ids.length > 0 ? await variantsOf(tx, businessId, ids) : [];
    const planned = await planListPrices(
      tx,
      businessId,
      change.listId,
      variants,
      listChange(change),
    );
    const byId = new Map(variants.map((variant) => [variant.id, variant]));
    return {
      products: ids.length,
      prices: planned.length,
      sample: planned.slice(0, previewSize).map((item) => {
        const variant = byId.get(item.variantId)!;
        return {
          product: variant.product,
          variant: variantLabel(variant.optionNames, variant.options),
          from: item.from,
          to: item.to,
        };
      }),
    };
  });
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
): Promise<{ products: number; prices?: number; hiddenPhotos?: string[] }> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const ids = await selectedProducts(tx, businessId, selection, limit, true);
    if (ids.length === 0) {
      // Still refuse a list that is not this business's, as the preview does.
      if (change.kind === "listPrice" || change.kind === "listPercent") {
        await planListPrices(tx, businessId, change.listId, [], listChange(change));
      }
      return { products: 0 };
    }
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
      case "status": {
        const changed = await tx
          .update(products)
          .set({ status: change.status })
          .where(mine)
          .returning({ images: products.images });
        if (change.status === "active") break;
        return { products: ids.length, hiddenPhotos: changed.flatMap((row) => row.images) };
      }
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
            price: changePriceByPercent(variant.price, change.percent),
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
      case "listPrice":
      case "listPercent": {
        const variants = await variantsOf(tx, businessId, ids);
        const planned = await planListPrices(
          tx,
          businessId,
          change.listId,
          variants,
          listChange(change),
        );
        await writeListPrices(tx, businessId, change.listId, planned);
        return { products: ids.length, prices: planned.length };
      }
      case "delete": {
        const gone = await tx.delete(products).where(mine).returning({ images: products.images });
        return { products: ids.length, hiddenPhotos: gone.flatMap((row) => row.images) };
      }
    }
    return { products: ids.length };
  });
}
