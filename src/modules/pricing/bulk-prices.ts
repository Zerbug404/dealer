import { and, eq, sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { changePriceByPercent, maxCents } from "@/lib/money";
import { UnknownPriceListError } from "./price-entries";
import { resolvePrices, type VariantRetail } from "./rules";
import { priceLists, prices } from "./schema";

// Changing one list's prices for many variants at once (M3 ticket 5). Catalog
// calls these inside its bulk change transaction, with the variants of the
// selected products, so it never touches the prices table itself.

export type ListPriceChange =
  | { kind: "set"; cents: number }
  /** Raises or lowers only entered prices; other variants keep following the list's rule. */
  | { kind: "percent"; percent: number };

/** One variant's price in the list before and after the change, in cents. */
export type PlannedPrice = { variantId: string; from: number; to: number };

/** Variant ids and numbers go into array text, so make sure they are what they claim. */
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function arrayText(values: readonly (string | number)[]): string {
  return `{${values.join(",")}}`;
}
function assertIds(ids: readonly string[]) {
  if (!ids.every((id) => uuidPattern.test(id))) throw new RangeError("Not a variant id");
}

/**
 * Works out what the change does to each variant, in the order given, leaving out
 * variants whose entered price would stay the same. The list must be one of this
 * business's lists other than Retail.
 */
export async function planListPrices(
  tx: Transaction,
  businessId: string,
  priceListId: string,
  variants: readonly VariantRetail[],
  change: ListPriceChange,
): Promise<PlannedPrice[]> {
  const [list] = await tx
    .select({
      id: priceLists.id,
      label: priceLists.label,
      isRetail: priceLists.isRetail,
      percentOffBp: priceLists.percentOffBp,
      showRetailStrike: priceLists.showRetailStrike,
    })
    .from(priceLists)
    .where(
      and(
        eq(priceLists.businessId, businessId),
        eq(priceLists.id, priceListId),
        eq(priceLists.isRetail, false),
      ),
    );
  if (!list) throw new UnknownPriceListError();
  if (variants.length === 0) return [];

  const ids = variants.map((variant) => variant.id);
  assertIds(ids);
  const rows = await tx
    .select({ variantId: prices.variantId, price: prices.price })
    .from(prices)
    .where(
      and(
        eq(prices.businessId, businessId),
        eq(prices.priceListId, list.id),
        sql`${prices.variantId} = any(${arrayText(ids)}::uuid[])`,
      ),
    );
  const entered = new Map(rows.map((row) => [row.variantId, row.price]));
  const resolved = resolvePrices(list, variants, entered);

  const planned: PlannedPrice[] = [];
  for (const variant of variants) {
    const own = entered.get(variant.id);
    if (change.kind === "set") {
      if (own === change.cents) continue;
      planned.push({
        variantId: variant.id,
        from: resolved.get(variant.id)!.price,
        to: change.cents,
      });
    } else if (own !== undefined) {
      const to = changePriceByPercent(own, change.percent);
      if (to !== own) planned.push({ variantId: variant.id, from: own, to });
    }
  }
  return planned;
}

/**
 * Saves planned prices as entered prices in the list. Pass only a plan that
 * planListPrices made for the same list in the same transaction, which checked it.
 */
export async function writeListPrices(
  tx: Transaction,
  businessId: string,
  priceListId: string,
  planned: readonly PlannedPrice[],
): Promise<void> {
  for (let start = 0; start < planned.length; start += 1_000) {
    const chunk = planned.slice(start, start + 1_000);
    const ids = chunk.map((item) => item.variantId);
    const amounts = chunk.map((item) => item.to);
    assertIds(ids);
    if (
      !amounts.every((amount) => Number.isSafeInteger(amount) && amount >= 0 && amount <= maxCents)
    ) {
      throw new RangeError("Not an amount in cents");
    }
    try {
      await tx.execute(sql`
        insert into prices (business_id, price_list_id, variant_id, price)
        select ${businessId}::uuid, ${priceListId}::uuid, x.id, x.price
        from unnest(${arrayText(ids)}::uuid[], ${arrayText(amounts)}::bigint[]) as x(id, price)
        on conflict (price_list_id, variant_id) do update set price = excluded.price`);
    } catch (error) {
      // A list deleted since planning fails its foreign key.
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      if ((cause as { code?: string } | undefined)?.code === "23503") {
        throw new UnknownPriceListError();
      }
      throw error;
    }
  }
}
