import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { NotFoundError, withBusiness } from "@/lib/tenancy";
import { replaceVariantPrices, type EnteredPrices } from "@/modules/pricing/price-entries";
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
  }[];
};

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

/** A product with its variants in order, or null when this business has no such product. */
export function getProductForEdit(
  businessId: string,
  userId: string,
  productId: string,
): Promise<EditableProduct | null> {
  if (!uuidPattern.test(productId)) return Promise.resolve(null);
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [product] = await tx
      .select()
      .from(products)
      .where(and(eq(products.businessId, businessId), eq(products.id, productId)));
    if (!product) return null;
    const variants = await tx
      .select()
      .from(productVariants)
      .where(
        and(eq(productVariants.businessId, businessId), eq(productVariants.productId, productId)),
      )
      .orderBy(asc(productVariants.position), asc(productVariants.createdAt));
    return {
      id: product.id,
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
      images: product.images,
      variants: variants.map((variant) => ({
        id: variant.id,
        sku: variant.sku,
        barcode: variant.barcode,
        options: variant.options,
        retailPrice: variant.retailPrice,
        stockQty: variant.stockQty,
        lowStockLevel: variant.lowStockLevel,
      })),
    };
  });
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
 * Returns the product id.
 */
export function saveProduct(
  businessId: string,
  userId: string,
  input: ProductInput,
  productId: string | null = null,
): Promise<string> {
  if (productId !== null && !uuidPattern.test(productId)) throw new NotFoundError();
  return withBusiness(businessId, userId, async ({ tx }) => {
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
      if (productId) {
        const [updated] = await tx
          .update(products)
          .set(fields)
          .where(and(eq(products.businessId, businessId), eq(products.id, productId)))
          .returning({ id: products.id });
        if (!updated) throw new NotFoundError();
        id = updated.id;
        const keep = input.variants.flatMap((variant) => (variant.id ? [variant.id] : []));
        await tx
          .delete(productVariants)
          .where(
            and(
              eq(productVariants.productId, id),
              keep.length > 0 ? notInArray(productVariants.id, keep) : sql`true`,
            ),
          );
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

/** Deletes a product and its variants. */
export function deleteProduct(businessId: string, userId: string, productId: string) {
  if (!uuidPattern.test(productId)) throw new NotFoundError();
  return withBusiness(businessId, userId, async ({ tx }) => {
    const deleted = await tx
      .delete(products)
      .where(and(eq(products.businessId, businessId), eq(products.id, productId)))
      .returning({ id: products.id });
    if (deleted.length === 0) throw new NotFoundError();
  });
}
