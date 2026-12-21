"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { importFields, priceListHeader } from "./import-rules";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { exportFields, exportLimits, exportProductRows } from "./queries";
import { parseProductListQuery } from "./rules";

// Exporting products. Staff and owners may both export (product work).

export type ExportResult =
  | {
      ok: true;
      headers: string[];
      rows: string[][];
      nextOffset: number | null;
      totals: { rows: number; products: number } | null;
    }
  | { ok: false; error: string };

const slugInput = z.string().min(1).max(60);
const filterInput = z
  .object({
    q: z.string().max(200),
    category: z.string().max(60),
    status: z.string().max(20),
    stock: z.string().max(20),
    list: z.uuid(),
  })
  .partial()
  .strict()
  .optional();
const offsetInput = z.number().int().min(0).max(exportLimits.maxRows);

function imageUrl(path: string) {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return `${base}/storage/v1/object/public/product-images/${path}`;
}

/**
 * One page of the products matching the list filters, as rows of text, one per variant.
 * Call again with `nextOffset` until it is null.
 */
export async function exportProductsAction(
  slug: string,
  filters: unknown,
  offset: unknown = 0,
): Promise<ExportResult> {
  const user = await requireUser(`/w/${encodeURIComponent(String(slug))}/products`);
  const parsedSlug = slugInput.safeParse(slug);
  const parsedFilters = filterInput.safeParse(filters);
  const parsedOffset = offsetInput.safeParse(offset);
  const business = parsedSlug.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsedSlug.data && item.status === "active",
      )
    : undefined;
  if (!business || !parsedFilters.success || !parsedOffset.success) {
    return { ok: false, error: "This business was not found. Reload the page." };
  }
  const query = { ...parseProductListQuery(parsedFilters.data ?? {}), page: 1 };
  try {
    const lists = (await listPriceLists(business.id, user.id))
      .filter((list) => !list.isRetail)
      .map((list) => ({ id: list.id, name: list.name }));
    const page = await exportProductRows(
      business.id,
      user.id,
      query,
      imageUrl,
      lists,
      parsedOffset.data,
    );
    if (page.tooMany) {
      return {
        ok: false,
        error: `Export up to ${exportLimits.maxRows.toLocaleString("en-US")} rows at a time. Filter the list first.`,
      };
    }
    return {
      ok: true,
      headers: [
        ...exportFields.map((field) => importFields[field].label),
        ...lists.map((list) => priceListHeader(list.name)),
      ],
      rows: page.rows,
      nextOffset: page.nextOffset,
      totals: page.totals,
    };
  } catch (error) {
    console.error("exportProductsAction failed", {
      name: error instanceof Error ? error.name : typeof error,
    });
    return { ok: false, error: "The export did not finish. Try again." };
  }
}
