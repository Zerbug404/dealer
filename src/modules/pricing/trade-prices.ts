import { sql } from "drizzle-orm";
import { z } from "zod";
import { withUser } from "@/lib/tenancy";
import { likePattern } from "@/modules/catalog/rules";
import { resolvePrices, type ResolvedPrice } from "./rules";

// Trade prices on store pages (docs/specs/M3-pricing.md, ticket 10). Every call runs
// with only app.user_id set (withUser), never together with the store context; the
// database returns nothing unless the person is a member of the buyer business and
// that business is approved at the store. Callers must never cache the results for
// anyone else.

/** The most variants priced in one database call (app.trade_prices). */
const chunkSize = 200;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * This buyer's prices for the given variants of the store, by variant id, resolved
 * with resolvePrices. Null when the buyer has no approved access there (they see
 * Retail). Variants that are not the store's active products are left out.
 */
export async function storePrices(
  userId: string,
  storeSlug: string,
  buyerBusinessId: string,
  variantIds: readonly string[],
): Promise<Map<string, ResolvedPrice> | null> {
  const ids = [...new Set(variantIds.map((id) => id.toLowerCase()))].filter((id) =>
    uuidPattern.test(id),
  );
  if (ids.length === 0 || !uuidPattern.test(buyerBusinessId)) return null;
  return withUser(userId, async ({ tx }) => {
    const rows: {
      variant_id: string;
      retail_price: string | number;
      entered_price: string | number | null;
      list_id: string;
      list_label: string;
      percent_off_bp: number | null;
      show_retail_strike: boolean;
    }[] = [];
    for (let start = 0; start < ids.length; start += chunkSize) {
      const chunk = ids.slice(start, start + chunkSize);
      rows.push(
        ...(await tx.execute<(typeof rows)[number]>(sql`
          select variant_id, retail_price, entered_price, list_id, list_label, percent_off_bp,
            show_retail_strike
          from app.trade_prices(${storeSlug}, ${buyerBusinessId}::uuid,
            ${`{${chunk.join(",")}}`}::uuid[])`)),
      );
    }
    const first = rows[0];
    if (!first) return null;
    return resolvePrices(
      {
        id: first.list_id,
        isRetail: false,
        label: first.list_label,
        percentOffBp: first.percent_off_bp,
        showRetailStrike: first.show_retail_strike,
      },
      rows.map((row) => ({ id: row.variant_id, retailPrice: Number(row.retail_price) })),
      new Map(
        rows.flatMap((row) =>
          row.entered_price === null ? [] : [[row.variant_id, Number(row.entered_price)] as const],
        ),
      ),
    );
  });
}

const cents = z.number().int().min(0).max(100_000_000_000).nullable();
/** The furthest a trade catalog page can start (app.trade_catalog_page refuses more). */
export const tradeCatalogMaxOffset = 100_000;
const tradeCatalogFilter = z.object({
  /** Words to find in name, brand or SKU, as the Retail search takes them; empty for all. */
  search: z.string().max(100),
  categorySlug: z.string().max(100).nullable(),
  brand: z.string().max(100).nullable(),
  minPrice: cents,
  maxPrice: cents,
  inStock: z.boolean(),
  featuredOnly: z.boolean(),
  sort: z.enum(["featured", "newest", "price_asc", "price_desc"]),
  limit: z.number().int().min(1).max(100),
  offset: z.number().int().min(0).max(tradeCatalogMaxOffset),
});

export type TradeCatalogFilter = z.infer<typeof tradeCatalogFilter>;

export type TradeCatalogRow = {
  productId: string;
  /** The buyer's lowest and highest price among the product's variants, in cents. */
  lowPrice: number;
  highPrice: number;
};

/**
 * One page of the store's products filtered and sorted by this buyer's prices.
 * Empty when nothing matches or the buyer has no approved access; callers check
 * access first (myTradeAccess) and use the Retail catalog otherwise.
 */
export async function tradeCatalogPage(
  userId: string,
  storeSlug: string,
  buyerBusinessId: string,
  filter: TradeCatalogFilter,
): Promise<{ rows: TradeCatalogRow[]; total: number }> {
  if (!uuidPattern.test(buyerBusinessId)) return { rows: [], total: 0 };
  const f = tradeCatalogFilter.parse(filter);
  // Escaped exactly as the Retail search escapes it (listStoreProducts).
  const searchPattern = f.search ? likePattern(f.search) : null;
  return withUser(userId, async ({ tx }) => {
    const records = await tx.execute<{
      product_id: string;
      low_price: string | number;
      high_price: string | number;
      total: string | number;
    }>(sql`
      select product_id, low_price, high_price, total
      from app.trade_catalog_page(${storeSlug}, ${buyerBusinessId}::uuid,
        ${searchPattern}, ${f.categorySlug}, ${f.brand},
        ${f.minPrice}::bigint, ${f.maxPrice}::bigint, ${f.inStock},
        ${f.featuredOnly}, ${f.sort}, ${f.limit}, ${f.offset})`);
    return {
      total: records.length > 0 ? Number(records[0]!.total) : 0,
      rows: records.map((record) => ({
        productId: record.product_id,
        lowPrice: Number(record.low_price),
        highPrice: Number(record.high_price),
      })),
    };
  });
}
