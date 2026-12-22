// Order numbers for the Overview (docs/specs/M5-billing.md, ticket 8). Sales are the
// value of confirmed and completed orders by confirmation date; order counts are by
// submission date. Everything runs inside withBusiness.
import { and, desc, eq, sql } from "drizzle-orm";
import { localDay, rangeBounds, type DayRange, type PeriodValue } from "@/lib/ranges";
import { withBusiness } from "@/lib/tenancy";
import { formatOrderNumber, type OrderStatus } from "./rules";
import { orderItems, orders } from "./schema";

export type OrderTotals = {
  sales: PeriodValue;
  orders: PeriodValue;
  /** Whether the business has ever received an order. */
  anyOrders: boolean;
};

const sold = sql`${orders.status} in ('confirmed', 'completed')`;

export function orderTotals(
  businessId: string,
  userId: string,
  range: DayRange,
): Promise<OrderTotals> {
  const { from, to, previousFrom } = rangeBounds(range);
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({
        sales: sql<string>`coalesce(sum(${orders.total}) filter (where ${sold}
          and ${orders.confirmedAt} >= ${from} and ${orders.confirmedAt} < ${to}), 0)`,
        previousSales: sql<string>`coalesce(sum(${orders.total}) filter (where ${sold}
          and ${orders.confirmedAt} >= ${previousFrom} and ${orders.confirmedAt} < ${from}), 0)`,
        orders: sql<number>`count(*) filter (where ${orders.submittedAt} >= ${from}
          and ${orders.submittedAt} < ${to})::int`,
        previousOrders: sql<number>`count(*) filter (where ${orders.submittedAt} >= ${previousFrom}
          and ${orders.submittedAt} < ${from})::int`,
        any: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(eq(orders.businessId, businessId));
    return {
      sales: { current: Number(row?.sales ?? 0), previous: Number(row?.previousSales ?? 0) },
      orders: { current: Number(row?.orders ?? 0), previous: Number(row?.previousOrders ?? 0) },
      anyOrders: Number(row?.any ?? 0) > 0,
    };
  });
}

export type RecentOrder = {
  id: string;
  number: string;
  customerName: string;
  shopName: string | null;
  priceListName: string;
  trade: boolean;
  status: OrderStatus;
  total: number;
  submittedAt: Date;
};

/** The latest orders, newest first. */
export function recentOrders(
  businessId: string,
  userId: string,
  limit = 5,
): Promise<RecentOrder[]> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const rows = await tx
      .select({
        id: orders.id,
        number: orders.number,
        prefix: orders.numberPrefix,
        customerName: orders.customerName,
        shopName: orders.shopName,
        priceListName: orders.priceListName,
        trade: orders.trade,
        status: orders.status,
        total: orders.total,
        submittedAt: orders.submittedAt,
      })
      .from(orders)
      .where(eq(orders.businessId, businessId))
      .orderBy(desc(orders.submittedAt), desc(orders.number))
      .limit(limit);
    return rows.map(({ number, prefix, total, ...row }) => ({
      ...row,
      number: formatOrderNumber(prefix, number),
      total: Number(total),
    }));
  });
}

export type TopProduct = { name: string; quantity: number; value: number };

/**
 * Products by the value of confirmed and completed order lines in the range, by the
 * name copied onto the line (lines keep no product id).
 */
export function topSellingProducts(
  businessId: string,
  userId: string,
  range: DayRange,
  limit = 5,
): Promise<TopProduct[]> {
  const { from, to } = rangeBounds(range);
  return withBusiness(businessId, userId, async ({ tx }) => {
    const value = sql<string>`sum(${orderItems.lineTotal})`;
    const rows = await tx
      .select({
        name: orderItems.productName,
        quantity: sql<string>`sum(${orderItems.quantity})`,
        value,
      })
      .from(orderItems)
      .innerJoin(
        orders,
        and(eq(orders.businessId, orderItems.businessId), eq(orders.id, orderItems.orderId)),
      )
      .where(
        and(
          eq(orderItems.businessId, businessId),
          sold,
          sql`${orders.confirmedAt} >= ${from} and ${orders.confirmedAt} < ${to}`,
        ),
      )
      .groupBy(orderItems.productName)
      .orderBy(desc(value), orderItems.productName)
      .limit(limit);
    return rows.map((row) => ({
      name: row.name,
      quantity: Number(row.quantity),
      value: Number(row.value),
    }));
  });
}

export type DailyOrderTotals = Map<string, { sales: number; orders: number }>;

/**
 * Sales by confirmation day and orders by submission day, in the business's time
 * zone, for the days of the range that have any (see rangeDates for every day).
 */
export function dailyOrderTotals(
  businessId: string,
  userId: string,
  range: DayRange,
): Promise<DailyOrderTotals> {
  const { from, to } = rangeBounds(range);
  return withBusiness(businessId, userId, async ({ tx }) => {
    const salesDay = localDay(orders.confirmedAt, range.timeZone);
    const orderDay = localDay(orders.submittedAt, range.timeZone);
    const [sales, placed] = await Promise.all([
      tx
        .select({ day: salesDay, value: sql<string>`sum(${orders.total})` })
        .from(orders)
        .where(
          and(
            eq(orders.businessId, businessId),
            sold,
            sql`${orders.confirmedAt} >= ${from} and ${orders.confirmedAt} < ${to}`,
          ),
        )
        .groupBy(sql`1`),
      tx
        .select({ day: orderDay, value: sql<number>`count(*)::int` })
        .from(orders)
        .where(
          and(
            eq(orders.businessId, businessId),
            sql`${orders.submittedAt} >= ${from} and ${orders.submittedAt} < ${to}`,
          ),
        )
        .groupBy(sql`1`),
    ]);
    const days: DailyOrderTotals = new Map();
    const at = (day: string) => {
      const entry = days.get(day) ?? { sales: 0, orders: 0 };
      days.set(day, entry);
      return entry;
    };
    for (const row of sales) at(row.day).sales = Number(row.value);
    for (const row of placed) at(row.day).orders = Number(row.value);
    return days;
  });
}
