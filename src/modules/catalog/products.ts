import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { NotFoundError, withBusiness } from "@/lib/tenancy";
import {
  enteredPricesIn,
  replaceVariantPrices,
  type EnteredPrices,
} from "@/modules/pricing/price-entries";
import { alreadySaved, productVersion } from "./product-version";
import { skuKey } from "./rules";
import { products, productVariants, type ProductStatus } from "./schema";
import type { ProductInput } from "./validation";

// Creating, editing and deleting one product with its variants. Callers validate
// input with productInput first; the database checks it again.

export type EditableProduct = {
  id: string;
  name: string;
  description: string;
  categoryId: string | null;
  brand: string;
  tag: string;
  unit: string;
  packSize: number;
  minOrderQty: number;
  status: ProductStatus;
  featured: boolean;
  optionNames: string[];
  /** Storage paths of the product's photos; the first is the cover. */
  images: string[];
  variants: {
    id: string;
    sku: string;
    barcode: string;
    options: Record<string, string>;
    retailPrice: number;
    stockQty: number | null;
    lowStockLevel: number | null;
    /** Entered prices by price list id; lists left out use their rule. */
    prices: EnteredPrices;
  }[];
  /** Fingerprint of the values above, sent back when the form is saved. */
  version: string;
};

/** The product was changed after the form was opened. Nothing was saved. */
export class ProductChangedError extends Error {
  constructor(readonly latest: EditableProduct) {
    super("Product changed since the form was opened");
    this.name = "ProductChangedError";
  }
}

/** The product being edited does not exist (any more) in this business. */
export class ProductGoneError extends NotFoundError {}

/** SKUs that another product of this business already uses. */
export class SkuTakenError extends Error {
  constructor(readonly skus: string[]) {
    super(`SKU already used: ${skus.join(", ")}`);
    this.name = "SkuTakenError";
  }
}

/** The category id does not belong to this business. */
export class UnknownCategoryError extends Error {
  constructor() {
    super("Unknown category");
    this.name = "UnknownCategoryError";
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A product as its form shows it. With `lock`, the product and its variants stay
 * locked until the transaction ends, so bulk changes, imports and other saves wait
 * and the values are the newest ones. Checkouts, which only refer to them, do not wait.
 */
async function readForEdit(
  tx: Transaction,
  businessId: string,
  productId: string,
  { lock }: { lock: boolean },
): Promise<EditableProduct | null> {
  const productQuery = tx
    .select()
    .from(products)
    .where(and(eq(products.businessId, businessId), eq(products.id, productId)));
  const [product] = lock ? await productQuery.for("no key update") : await productQuery;
  if (!product) return null;
  const variantQuery = tx
    .select()
    .from(productVariants)
    .where(
      and(eq(productVariants.businessId, businessId), eq(productVariants.productId, productId)),
    )
    .orderBy(asc(productVariants.position), asc(productVariants.createdAt), productVariants.id);
  const variants = lock ? await variantQuery.for("no key update") : await variantQuery;
  // Read after the locks: bulk changes, imports and saves of list prices hold the
  // product or variant. A price list deleted right now makes the save fail instead.
  const entered = await enteredPricesIn(
    tx,
    businessId,
    variants.map((variant) => variant.id),
  );
  const values = {
    name: product.name,
    description: product.description,
    categoryId: product.categoryId,
    brand: product.brand,
    tag: product.tag,
    unit: product.unit,
    packSize: product.packSize,
    minOrderQty: product.minOrderQty,
    status: product.status,
    featured: product.featured,
    optionNames: product.optionNames,
    variants: variants.map((variant) => ({
      id: variant.id,
      sku: variant.sku,
      barcode: variant.barcode,
      options: variant.options,
      retailPrice: variant.retailPrice,
      stockQty: variant.stockQty,
      lowStockLevel: variant.lowStockLevel,
      prices: entered.get(variant.id) ?? {},
    })),
  };
  return { id: product.id, images: product.images, ...values, version: productVersion(values) };
}

/** A product with its variants in order, or null when this business has no such product. */
export function getProductForEdit(
  businessId: string,
  userId: string,
  productId: string,
): Promise<EditableProduct | null> {
  if (!uuidPattern.test(productId)) return Promise.resolve(null);
  return withBusiness(businessId, userId, ({ tx }) =>
    readForEdit(tx, businessId, productId, { lock: false }),
  );
}

function databaseError(error: unknown): { code?: string; constraint?: string } {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const { code, constraint_name: constraint } =
    (cause as { code?: string; constraint_name?: string } | undefined) ?? {};
  return { code, constraint };
}

/**
 * Creates a product, or replaces an existing one's fields and variants. Variants
 * keep their id when the input carries it; variants left out are deleted.
 *
 * An edit carries the `version` its form was opened with. When the product has
 * changed since, nothing is saved and ProductChangedError holds the newest one.
 * Returns the product id.
 */
export function saveProduct(
  businessId: string,
  userId: string,
  input: ProductInput,
  productId: string | null = null,
  version: string | null = null,
): Promise<string> {
  if (productId !== null && !uuidPattern.test(productId)) throw new ProductGoneError();
  return withBusiness(businessId, userId, async ({ tx }) => {
    let stored: EditableProduct | null = null;
    if (productId) {
      stored = await readForEdit(tx, businessId, productId, { lock: true });
      if (!stored) throw new ProductGoneError();
      if (stored.version !== version) {
        // Sent again after its answer was lost: it is saved, so say so.
        if (alreadySaved(input, stored)) return productId;
        throw new ProductChangedError(stored);
      }
    }

    const fields = {
      name: input.name,
      description: input.description,
      categoryId: input.categoryId,
      brand: input.brand,
      tag: input.tag,
      unit: input.unit,
      packSize: input.packSize,
      minOrderQty: input.minOrderQty,
      status: input.status,
      ...(input.featured === undefined ? {} : { featured: input.featured }),
      optionNames: input.optionNames,
    };

    // SKUs used by any other product of this business.
    const keys = input.variants.map((variant) => skuKey(variant.sku));
    const taken = await tx
      .select({ sku: productVariants.sku })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.businessId, businessId),
          inArray(sql`lower(${productVariants.sku})`, keys),
          productId ? sql`${productVariants.productId} <> ${productId}::uuid` : sql`true`,
        ),
      );
    if (taken.length > 0) throw new SkuTakenError(taken.map((row) => row.sku));

    try {
      let id: string;
      if (stored) {
        const [updated] = await tx
          .update(products)
          .set(fields)
          .where(and(eq(products.businessId, businessId), eq(products.id, stored.id)))
          .returning({ id: products.id });
        if (!updated) throw new NotFoundError();
        id = updated.id;
        const keep = input.variants.flatMap((variant) => (variant.id ? [variant.id] : []));
        // Only variants this form knew: one an import adds right now is not deleted.
        const removed = stored.variants.map((v) => v.id).filter((known) => !keep.includes(known));
        if (removed.length > 0) {
          await tx
            .delete(productVariants)
            .where(and(eq(productVariants.productId, id), inArray(productVariants.id, removed)));
        }
        // Clear the SKUs being kept first, so two variants can swap SKUs.
        if (keep.length > 0) {
          await tx
            .update(productVariants)
            .set({ sku: sql`'~' || ${productVariants.id}::text` })
            .where(and(eq(productVariants.productId, id), inArray(productVariants.id, keep)));
        }
      } else {
        const [created] = await tx
          .insert(products)
          .values({ businessId, ...fields })
          .returning({
            id: products.id,
          });
        id = created!.id;
      }

      const priced: { variantId: string; prices: EnteredPrices }[] = [];
      for (const [position, variant] of input.variants.entries()) {
        const values = {
          sku: variant.sku,
          barcode: variant.barcode,
          options: variant.options,
          retailPrice: variant.retailPrice,
          stockQty: variant.stockQty,
          lowStockLevel: variant.lowStockLevel,
          position,
        };
        if (variant.id && productId) {
          const [updated] = await tx
            .update(productVariants)
            .set(values)
            .where(and(eq(productVariants.id, variant.id), eq(productVariants.productId, id)))
            .returning({ id: productVariants.id });
          if (!updated) throw new NotFoundError();
          if (variant.prices) priced.push({ variantId: updated.id, prices: variant.prices });
        } else {
          const [created] = await tx
            .insert(productVariants)
            .values({ businessId, productId: id, ...values })
            .returning({ id: productVariants.id });
          if (variant.prices) priced.push({ variantId: created!.id, prices: variant.prices });
        }
      }
      await replaceVariantPrices(tx, businessId, priced);
      return id;
    } catch (error) {
      const { code, constraint } = databaseError(error);
      if (code === "23503" && constraint?.includes("category")) throw new UnknownCategoryError();
      if (code === "23505" && constraint === "product_variants_sku_idx") {
        throw new SkuTakenError(input.variants.map((v) => v.sku));
      }
      throw error;
    }
  });
}

/** Deletes a product and its variants. Returns the paths of its photos. */
export function deleteProduct(businessId: string, userId: string, productId: string) {
  if (!uuidPattern.test(productId)) throw new NotFoundError();
  return withBusiness(businessId, userId, async ({ tx }) => {
    const deleted = await tx
      .delete(products)
      .where(and(eq(products.businessId, businessId), eq(products.id, productId)))
      .returning({ images: products.images });
    if (!deleted[0]) throw new NotFoundError();
    return deleted[0].images;
  });
}
