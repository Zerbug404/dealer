"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { NotFoundError } from "@/lib/tenancy";
import { maxCents, PriceTooHighError } from "@/lib/money";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { UnknownPriceListError } from "@/modules/pricing/price-entries";
import {
  applyBulkChange,
  maxBulkProducts,
  previewListChange,
  TooManyProductsError,
  type BulkSelection,
  type ListChangePreview,
} from "./bulk";
import { deleteProduct, saveProduct, SkuTakenError, UnknownCategoryError } from "./products";
import { parseProductListQuery, productPageSizes, productStockFilters } from "./rules";
import { fieldErrors, productInput } from "./validation";

// Server actions for products. Staff and owners may both use them (docs/glossary.md).

export type ProductResult =
  { ok: true; id: string } | { ok: false; error: string; fieldErrors?: Record<string, string> };
export type DeleteResult = { ok: true } | { ok: false; error: string };

const slugInput = z.string().min(1).max(60);
const notFound = { ok: false as const, error: "This product was not found. Reload the page." };

function logFailure(where: string, error: unknown) {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: (cause as { code?: string } | undefined)?.code,
  });
}

/** The active business behind a store address, among the signed-in person's own. */
async function myBusiness(userId: string, slug: unknown) {
  const parsed = slugInput.safeParse(slug);
  if (!parsed.success) return null;
  const business = (await listMyBusinesses(userId)).find(
    (item) => item.slug === parsed.data && item.status === "active",
  );
  return business ?? null;
}

/** Creates a product (productId null) or saves changes to one. */
export async function saveProductAction(
  slug: string,
  productId: string | null,
  values: unknown,
): Promise<ProductResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products`);
  const business = await myBusiness(user.id, slug);
  if (!business) return notFound;
  const id = productId === null ? null : z.uuid().safeParse(productId);
  if (id && !id.success) return notFound;
  const input = productInput.safeParse(values);
  if (!input.success) {
    return {
      ok: false,
      error: "Check the highlighted fields.",
      fieldErrors: fieldErrors(input.error),
    };
  }
  try {
    const saved = await saveProduct(business.id, user.id, input.data, id ? id.data : null);
    revalidatePath(`/w/${business.slug}/products`);
    return { ok: true, id: saved };
  } catch (error) {
    if (error instanceof SkuTakenError) {
      const taken = new Set(error.skus.map((sku) => sku.toLowerCase()));
      const errors: Record<string, string> = {};
      input.data.variants.forEach((variant, index) => {
        if (taken.has(variant.sku.toLowerCase())) {
          errors[`variants.${index}.sku`] = "Another product already uses this SKU.";
        }
      });
      return { ok: false, error: "Another product already uses this SKU.", fieldErrors: errors };
    }
    if (error instanceof UnknownCategoryError) {
      return {
        ok: false,
        error: "This category no longer exists. Choose another.",
        fieldErrors: { categoryId: "Choose another category." },
      };
    }
    if (error instanceof UnknownPriceListError) {
      return { ok: false, error: "A price list was changed or deleted. Reload the page." };
    }
    if (error instanceof NotFoundError) return notFound;
    logFailure("saveProductAction failed", error);
    return { ok: false, error: "The product was not saved. Try again." };
  }
}

/** Deletes a product and its variants. */
export async function deleteProductAction(slug: string, productId: string): Promise<DeleteResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products`);
  const business = await myBusiness(user.id, slug);
  const id = z.uuid().safeParse(productId);
  if (!business || !id.success) return notFound;
  try {
    await deleteProduct(business.id, user.id, id.data);
  } catch (error) {
    if (error instanceof NotFoundError) return notFound;
    logFailure("deleteProductAction failed", error);
    return { ok: false, error: "The product was not deleted. Try again." };
  }
  revalidatePath(`/w/${business.slug}/products`);
  return { ok: true };
}

export type BulkResult =
  { ok: true; products: number; prices?: number } | { ok: false; error: string };

// Strict, so a mistyped or stale filter is refused instead of widening to every product.
const listFilterInput = z
  .object({
    q: z.string().max(100),
    category: z.union([z.literal("none"), z.uuid()]),
    status: z.enum(["active", "hidden"]),
    stock: z.enum(productStockFilters),
    list: z.uuid(),
  })
  .partial()
  .strict();

const bulkSelectionInput = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("ids"),
    ids: z
      .array(z.uuid())
      .min(1)
      .max(Math.max(...productPageSizes)),
  }),
  z.object({ kind: z.literal("filter"), filters: listFilterInput }),
]);

const centsInput = z.number().int().min(0).max(maxCents);
const percentInput = z
  .number()
  .min(-99.99)
  .max(1000)
  .refine((value) => value !== 0 && Math.abs(value * 100 - Math.round(value * 100)) < 1e-6);

const listChangeInput = [
  z.object({ kind: z.literal("listPrice"), listId: z.uuid(), cents: centsInput }),
  z.object({ kind: z.literal("listPercent"), listId: z.uuid(), percent: percentInput }),
] as const;

const bulkChangeInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("category"), categoryId: z.uuid().nullable() }),
  z.object({ kind: z.literal("status"), status: z.enum(["active", "hidden"]) }),
  z.object({ kind: z.literal("featured"), featured: z.boolean() }),
  z.object({ kind: z.literal("price"), cents: centsInput }),
  z.object({ kind: z.literal("percent"), percent: percentInput }),
  ...listChangeInput,
  z.object({ kind: z.literal("delete") }),
]);

const listBulkChangeInput = z.discriminatedUnion("kind", [...listChangeInput]);

function bulkSelection(chosen: z.infer<typeof bulkSelectionInput>): BulkSelection {
  return chosen.kind === "ids"
    ? { kind: "ids", ids: chosen.ids.map((id) => id.toLowerCase()) }
    : { kind: "filter", query: parseProductListQuery(chosen.filters) };
}

/** The message for a bulk change that failed in a way the person can fix, or null. */
function bulkError(error: unknown): string | null {
  if (error instanceof TooManyProductsError) {
    return `Change up to ${maxBulkProducts.toLocaleString("en-US")} products at a time. Filter the list first.`;
  }
  if (error instanceof UnknownCategoryError) return "This category was not found. Reload the page.";
  if (error instanceof UnknownPriceListError) {
    return "This price list was changed or deleted. Reload the page.";
  }
  if (error instanceof PriceTooHighError) {
    return "This raise makes a price too large. Use a smaller percentage.";
  }
  return null;
}

export type BulkPreviewResult = ({ ok: true } & ListChangePreview) | { ok: false; error: string };

/** Shows what a change to one price list's prices would do, without saving it. */
export async function previewBulkPricesAction(
  slug: string,
  selection: unknown,
  change: unknown,
): Promise<BulkPreviewResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products`);
  const business = await myBusiness(user.id, slug);
  const parsedSelection = bulkSelectionInput.safeParse(selection);
  const parsedChange = listBulkChangeInput.safeParse(change);
  if (!business) return { ok: false, error: "This business was not found. Reload the page." };
  if (!parsedSelection.success || !parsedChange.success) {
    return { ok: false, error: "This change could not be read. Reload the page and try again." };
  }
  try {
    const preview = await previewListChange(
      business.id,
      user.id,
      bulkSelection(parsedSelection.data),
      parsedChange.data,
    );
    return { ok: true, ...preview };
  } catch (error) {
    const message = bulkError(error);
    if (message) return { ok: false, error: message };
    logFailure("previewBulkPricesAction failed", error);
    return { ok: false, error: "The preview did not load. Try again." };
  }
}

/** Applies one change to the selected products, or to every product matching the filters. */
export async function bulkProductsAction(
  slug: string,
  selection: unknown,
  change: unknown,
): Promise<BulkResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products`);
  const business = await myBusiness(user.id, slug);
  const parsedSelection = bulkSelectionInput.safeParse(selection);
  const parsedChange = bulkChangeInput.safeParse(change);
  if (!business) return { ok: false, error: "This business was not found. Reload the page." };
  if (!parsedSelection.success || !parsedChange.success) {
    return { ok: false, error: "This change could not be read. Reload the page and try again." };
  }
  try {
    const result = await applyBulkChange(
      business.id,
      user.id,
      bulkSelection(parsedSelection.data),
      parsedChange.data,
    );
    revalidatePath(`/w/${business.slug}/products`);
    return { ok: true, products: result.products, prices: result.prices };
  } catch (error) {
    const message = bulkError(error);
    if (message) return { ok: false, error: message };
    logFailure("bulkProductsAction failed", error);
    return { ok: false, error: "The change was not saved. Try again." };
  }
}
