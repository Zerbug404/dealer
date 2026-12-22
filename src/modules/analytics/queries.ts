// Read functions over analytics_events (docs/specs/M5-billing.md). Events hold no
// personal data; members of the business read their own through withBusiness.
import { and, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { localDay, rangeBounds, type DayRange, type PeriodValue } from "@/lib/ranges";
import { productNames } from "@/modules/catalog/queries";
import { withBusiness } from "@/lib/tenancy";
import { analyticsEventKinds, analyticsEvents, type AnalyticsEventKind } from "./schema";

/** How many events of one kind fell in the range and in the period before it. */
export function countEvents(
  businessId: string,
  userId: string,
  kind: AnalyticsEventKind,
  range: DayRange,
): Promise<PeriodValue> {
  const { from, to, previousFrom } = rangeBounds(range);
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({
        current: sql<number>`count(*) filter (where ${analyticsEvents.occurredAt} >= ${from})::int`,
        previous: sql<number>`count(*) filter (where ${analyticsEvents.occurredAt} < ${from})::int`,
      })
      .from(analyticsEvents)
      .where(
        and(
          eq(analyticsEvents.businessId, businessId),
          eq(analyticsEvents.kind, kind),
          sql`${analyticsEvents.occurredAt} >= ${previousFrom} and ${analyticsEvents.occurredAt} < ${to}`,
        ),
      );
    return { current: Number(row?.current ?? 0), previous: Number(row?.previous ?? 0) };
  });
}

const inRange = (range: DayRange) => {
  const { from, to } = rangeBounds(range);
  return sql`${analyticsEvents.occurredAt} >= ${from} and ${analyticsEvents.occurredAt} < ${to}`;
};

/** Events of one kind per day of the range in the time zone, for days that have any. */
export function eventsByDay(
  businessId: string,
  userId: string,
  kind: AnalyticsEventKind,
  range: DayRange,
): Promise<Map<string, number>> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const day = localDay(analyticsEvents.occurredAt, range.timeZone);
    const rows = await tx
      .select({ day, count: sql<number>`count(*)::int` })
      .from(analyticsEvents)
      .where(
        and(
          eq(analyticsEvents.businessId, businessId),
          eq(analyticsEvents.kind, kind),
          inRange(range),
        ),
      )
      .groupBy(sql`1`);
    return new Map(rows.map((row) => [row.day, Number(row.count)]));
  });
}

/** The storefront funnel: how many events of each kind fell in the range. */
export function funnelCounts(
  businessId: string,
  userId: string,
  range: DayRange,
): Promise<Record<AnalyticsEventKind, number>> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const rows = await tx
      .select({ kind: analyticsEvents.kind, count: sql<number>`count(*)::int` })
      .from(analyticsEvents)
      .where(
        and(
          eq(analyticsEvents.businessId, businessId),
          inArray(analyticsEvents.kind, [...analyticsEventKinds]),
          inRange(range),
        ),
      )
      .groupBy(analyticsEvents.kind);
    const counts = Object.fromEntries(analyticsEventKinds.map((kind) => [kind, 0])) as Record<
      AnalyticsEventKind,
      number
    >;
    for (const row of rows) counts[row.kind] = Number(row.count);
    return counts;
  });
}

export type ProductEventRow = { productId: string; name: string; count: number };

/**
 * Products with the most views or adds to cart in the range. Products deleted since
 * are left out (their events stay in the totals), so the list can be shorter than the limit.
 */
export async function topProductEvents(
  businessId: string,
  userId: string,
  kind: "product_view" | "add_to_cart",
  range: DayRange,
  limit = 5,
): Promise<ProductEventRow[]> {
  const rows = await withBusiness(businessId, userId, ({ tx }) => {
    const count = sql<number>`count(*)::int`;
    return tx
      .select({ productId: sql<string>`${analyticsEvents.productId}`, count })
      .from(analyticsEvents)
      .where(
        and(
          eq(analyticsEvents.businessId, businessId),
          eq(analyticsEvents.kind, kind),
          isNotNull(analyticsEvents.productId),
          inRange(range),
        ),
      )
      .groupBy(analyticsEvents.productId)
      .orderBy(desc(count), analyticsEvents.productId)
      .limit(limit * 4);
  });
  const names = await productNames(
    businessId,
    userId,
    rows.map((row) => row.productId),
  );
  return rows
    .filter((row) => names.has(row.productId))
    .slice(0, limit)
    .map((row) => ({
      productId: row.productId,
      name: names.get(row.productId)!,
      count: Number(row.count),
    }));
}
