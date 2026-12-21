import { and, eq, inArray, notInArray, sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { withBusiness } from "@/lib/tenancy";
import { priceLists, prices } from "./schema";

// Entered prices per variant (M3 ticket 4). Catalog calls these when it shows and
// saves a product; it never reads the prices table itself (docs/rules/modules.md).

/** Entered prices of one variant, by price list id, in cents. */
export type EnteredPrices = Record<string, number>;

/** A price list id that is not one of this business's lists other than Retail. */
export class UnknownPriceListError extends Error {
  constructor() {
    super("Unknown price list");
    this.name = "UnknownPriceListError";
  }
}

/**
 * A condition, for catalog's product list query, that the variant whose id is
 * `variantId` has an entered price in the list, within the business in `businessId`.
 */
export function hasEnteredPrice(businessId: SQL, variantId: SQL, priceListId: string): SQL {
  return sql`exists (
    select 1 from prices pr
    where pr.business_id = ${businessId} and pr.variant_id = ${variantId}
      and pr.price_list_id = ${priceListId}::uuid
  )`;
}

/** Entered prices for these variants of the business, by variant id. */
export async function enteredPricesFor(
  businessId: string,
  userId: string,
  variantIds: readonly string[],
): Promise<Map<string, EnteredPrices>> {
  if (variantIds.length === 0) return new Map();
  return withBusiness(businessId, userId, ({ tx }) => enteredPricesIn(tx, businessId, variantIds));
}

/** The same, inside the caller's `withBusiness` transaction (exports and imports). */
export async function enteredPricesIn(
  tx: Transaction,
  businessId: string,
  variantIds: readonly string[],
): Promise<Map<string, EnteredPrices>> {
  const found = new Map<string, EnteredPrices>();
  if (variantIds.length === 0) return found;
  const rows = await tx
    .select({
      variantId: prices.variantId,
      priceListId: prices.priceListId,
      price: prices.price,
    })
    .from(prices)
    .where(and(eq(prices.businessId, businessId), inArray(prices.variantId, [...variantIds])));
  for (const row of rows) {
    const entry = found.get(row.variantId) ?? {};
    entry[row.priceListId] = row.price;
    found.set(row.variantId, entry);
  }
  return found;
}

/**
 * Makes each variant's entered prices exactly `prices`: lists left out lose their
 * entered price. Runs inside the caller's `withBusiness` transaction, so a product
 * and its prices save together. Every list must be one of this business's lists
 * other than Retail, or nothing is saved.
 */
export async function replaceVariantPrices(
  tx: Transaction,
  businessId: string,
  rows: readonly { variantId: string; prices: EnteredPrices }[],
): Promise<void> {
  if (rows.length === 0) return;
  const listIds = [...new Set(rows.flatMap((row) => Object.keys(row.prices)))];
  if (listIds.length > 0) {
    const known = await tx
      .select({ id: priceLists.id })
      .from(priceLists)
      .where(
        and(
          eq(priceLists.businessId, businessId),
          eq(priceLists.isRetail, false),
          inArray(priceLists.id, listIds),
        ),
      );
    if (known.length !== listIds.length) throw new UnknownPriceListError();
  }
  for (const row of rows) {
    const keep = Object.keys(row.prices);
    await tx
      .delete(prices)
      .where(
        and(
          eq(prices.businessId, businessId),
          eq(prices.variantId, row.variantId),
          keep.length > 0 ? notInArray(prices.priceListId, keep) : sql`true`,
        ),
      );
  }
  const values = rows.flatMap((row) =>
    Object.entries(row.prices).map(([priceListId, price]) => ({
      businessId,
      priceListId,
      variantId: row.variantId,
      price,
    })),
  );
  if (values.length === 0) return;
  try {
    await tx
      .insert(prices)
      .values(values)
      .onConflictDoUpdate({
        target: [prices.priceListId, prices.variantId],
        set: { price: sql`excluded.price` },
      });
  } catch (error) {
    // A list deleted since the check above fails its foreign key.
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    if ((cause as { code?: string } | undefined)?.code === "23503") {
      throw new UnknownPriceListError();
    }
    throw error;
  }
}
