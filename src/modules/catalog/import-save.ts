import { and, eq, sql } from "drizzle-orm";
import { type BusinessContext, NotFoundError, withBusiness } from "@/lib/tenancy";
import {
  changeVariantPrices,
  UnknownPriceListError,
  type VariantPriceChanges,
} from "@/modules/pricing/price-entries";
import { ensureCategories, maxCategories } from "./categories";
import type { ImportBatchInput } from "./import-input";
import type { SavedImportMapping } from "./import-rules";
import { planImportBatch, type ProductWrite, type RowResult } from "./imports";
import { importJobs, products, productVariants, type ImportMode } from "./schema";

// Saving an import: an import record, then batches of up to 250 rows, each planned
// and written in one transaction while imports into the business are locked.
// A product that fails to save is reported on its rows; the rest of the batch
// still saves (docs/specs/M1-products.md, "Import rules").

async function hasImages(tx: BusinessContext["tx"], businessId: string, productId: string) {
  const rows = await tx.execute<{ count: number }>(
    sql`select cardinality(images) as count from products
        where business_id = ${businessId} and id = ${productId}`,
  );
  return Number(rows[0]?.count ?? 0) > 0;
}

/** Products saved with image links and no photos yet, for the image step (ticket 8). */
export type SavedImages = { productId: string; imageUrls: string[] };
export type BatchResult = { rows: RowResult[]; images: SavedImages[]; hiddenPhotos: string[] };

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function databaseError(error: unknown): { code?: string; constraint?: string } {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  const { code, constraint_name: constraint } =
    (cause as { code?: string; constraint_name?: string } | undefined) ?? {};
  return { code, constraint };
}

/** Starts an import record for this person and returns its id. */
export function startImport(
  businessId: string,
  userId: string,
  input: { fileName: string; mapping: SavedImportMapping; mode: ImportMode; totalRows: number },
): Promise<string> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .insert(importJobs)
      .values({
        businessId,
        createdBy: userId,
        fileName: input.fileName,
        mapping: input.mapping as Record<string, string>,
        mode: input.mode,
        totalRows: input.totalRows,
      })
      .returning({ id: importJobs.id });
    return row!.id;
  });
}

/** Rows a browser found problems in, before sending anything, added to the record. */
export function finishImport(
  businessId: string,
  userId: string,
  jobId: string,
  { failedBeforeSaving }: { failedBeforeSaving: number },
): Promise<void> {
  if (!uuidPattern.test(jobId)) return Promise.reject(new NotFoundError());
  return withBusiness(businessId, userId, async ({ tx }) => {
    const updated = await tx
      .update(importJobs)
      .set({
        status: "done",
        // Never more rows than the file had.
        failedCount: sql`least(${importJobs.failedCount} + ${failedBeforeSaving}, greatest(${importJobs.totalRows} - ${importJobs.createdCount} - ${importJobs.updatedCount} - ${importJobs.unchangedCount} - ${importJobs.skippedCount}, 0))`,
        finishedAt: sql`now()`,
      })
      .where(
        and(
          eq(importJobs.businessId, businessId),
          eq(importJobs.id, jobId),
          eq(importJobs.createdBy, userId),
          eq(importJobs.status, "running"),
        ),
      )
      .returning({ id: importJobs.id });
    if (updated.length === 0) throw new NotFoundError();
  });
}

async function writeProduct(
  tx: BusinessContext["tx"],
  businessId: string,
  write: ProductWrite,
  categoryId: string | null | undefined,
  unchanged: Set<number>,
): Promise<string> {
  let productId = write.id;
  if (productId) {
    const changes = { ...write.changes, ...(categoryId !== undefined ? { categoryId } : {}) };
    if (Object.keys(changes).length > 0) {
      const updated = await tx
        .update(products)
        .set(changes)
        .where(and(eq(products.businessId, businessId), eq(products.id, productId)))
        .returning({ id: products.id });
      if (updated.length === 0) throw new NotFoundError();
    }
  } else {
    const [created] = await tx
      .insert(products)
      .values({
        businessId,
        name: write.name,
        optionNames: write.optionNames,
        categoryId: categoryId ?? null,
        ...write.changes,
      })
      .returning({ id: products.id });
    productId = created!.id;
  }

  const [last] = await tx
    .select({ position: sql<number>`coalesce(max(${productVariants.position}), -1)::int` })
    .from(productVariants)
    .where(
      and(eq(productVariants.businessId, businessId), eq(productVariants.productId, productId)),
    );
  let position = last?.position ?? -1;
  const priceChanges: VariantPriceChanges[] = [];

  for (const variant of write.variants) {
    if (variant.id && unchanged.has(variant.line)) continue;
    let variantId = variant.id;
    if (variant.id) {
      // A row that changes only list prices has nothing to write here.
      const set: Record<string, unknown> = variant.optionsChanged
        ? { ...variant.changes, options: variant.options }
        : variant.changes;
      const updated =
        Object.keys(set).length === 0
          ? // Nothing to write, but the variant must still exist (a product edit may
            // have removed it since planning).
            await tx
              .select({ id: productVariants.id })
              .from(productVariants)
              .where(
                and(
                  eq(productVariants.businessId, businessId),
                  eq(productVariants.productId, productId),
                  eq(productVariants.id, variant.id),
                ),
              )
              .for("update")
          : await tx
              .update(productVariants)
              .set(set)
              .where(
                and(
                  eq(productVariants.businessId, businessId),
                  eq(productVariants.productId, productId),
                  eq(productVariants.id, variant.id),
                ),
              )
              .returning({ id: productVariants.id });
      if (updated.length === 0) throw new NotFoundError();
    } else {
      position += 1;
      const [inserted] = await tx
        .insert(productVariants)
        .values({
          businessId,
          productId,
          sku: variant.sku,
          options: variant.options,
          barcode: variant.changes.barcode ?? "",
          retailPrice: variant.changes.retailPrice!,
          stockQty: variant.changes.stockQty ?? null,
          lowStockLevel: variant.changes.lowStockLevel ?? null,
          position,
        })
        .returning({ id: productVariants.id });
      variantId = inserted!.id;
    }
    if (Object.keys(variant.prices.set).length > 0 || variant.prices.remove.length > 0) {
      priceChanges.push({ variantId: variantId!, ...variant.prices });
    }
  }
  // In the product's savepoint, so a product and its prices save together.
  await changeVariantPrices(tx, businessId, priceChanges);
  return productId;
}

/**
 * Plans and saves one batch into a running import. Rows the plan refuses, and
 * products that fail to save, come back as errors; the counts go on the record.
 */
export function saveImportBatch(
  businessId: string,
  userId: string,
  jobId: string,
  batch: ImportBatchInput,
): Promise<BatchResult> {
  if (!uuidPattern.test(jobId)) return Promise.reject(new NotFoundError());
  return withBusiness(businessId, userId, async (context) => {
    const { tx } = context;
    const [job] = await tx
      .select({ id: importJobs.id, mode: importJobs.mode })
      .from(importJobs)
      .where(
        and(
          eq(importJobs.businessId, businessId),
          eq(importJobs.id, jobId),
          eq(importJobs.createdBy, userId),
          eq(importJobs.status, "running"),
        ),
      )
      .for("update");
    if (!job || job.mode !== batch.mode) throw new NotFoundError();

    const plan = await planImportBatch(context, batch, { lock: true });
    const outcomes = new Map(plan.rows.map((row) => [row.line, row]));
    const unchanged = new Set(
      plan.rows.filter((row) => row.outcome === "unchanged").map((row) => row.line),
    );
    const categoryIds = await ensureCategories(
      tx,
      businessId,
      plan.writes.flatMap((write) =>
        write.categoryChanged && write.category ? [write.category] : [],
      ),
    );
    const images: SavedImages[] = [];
    const hiddenPhotos: string[] = [];

    for (const write of plan.writes) {
      const fail = (message: string) => {
        for (const variant of write.variants) {
          outcomes.set(variant.line, { line: variant.line, outcome: "error", message });
        }
      };
      let categoryId: string | null | undefined;
      if (write.categoryChanged && write.category) {
        categoryId = categoryIds.get(write.category.trim().replace(/\s+/g, " ").toLowerCase());
        if (!categoryId) {
          fail(`You have ${maxCategories} categories, the most allowed. Use an existing one.`);
          continue;
        }
      }
      try {
        // A savepoint per product, so one failure does not undo the batch.
        const productId = await tx.transaction((savepoint) =>
          writeProduct(savepoint, businessId, write, categoryId, unchanged),
        );
        hiddenPhotos.push(...write.hiddenPhotos);
        // Links are fetched only for products without photos, so importing the
        // same file again never adds the same pictures twice.
        if (write.imageUrls.length > 0 && !(await hasImages(tx, businessId, productId))) {
          images.push({ productId, imageUrls: write.imageUrls });
        }
      } catch (error) {
        const { code, constraint } = databaseError(error);
        if (code === "23505" && constraint?.startsWith("product_variants_sku")) {
          fail("Another product took this SKU while importing. Run the import again.");
        } else if (error instanceof UnknownPriceListError) {
          fail("A price list was changed or deleted while importing. Run the import again.");
        } else if (error instanceof NotFoundError || code === "23503") {
          fail("This product changed while importing. Run the import again.");
        } else {
          throw error;
        }
      }
    }

    const rows = [...outcomes.values()].sort((a, b) => a.line - b.line);
    const tally = (outcome: RowResult["outcome"]) =>
      rows.filter((row) => row.outcome === outcome).length;
    await tx
      .update(importJobs)
      .set({
        createdCount: sql`${importJobs.createdCount} + ${tally("new")}`,
        updatedCount: sql`${importJobs.updatedCount} + ${tally("updated")}`,
        unchangedCount: sql`${importJobs.unchangedCount} + ${tally("unchanged")}`,
        skippedCount: sql`${importJobs.skippedCount} + ${tally("skipped")}`,
        failedCount: sql`${importJobs.failedCount} + ${tally("error")}`,
      })
      .where(and(eq(importJobs.businessId, businessId), eq(importJobs.id, jobId)));
    return { rows, images, hiddenPhotos };
  });
}
