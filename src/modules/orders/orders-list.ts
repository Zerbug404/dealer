// The seller's orders list (docs/specs/M4-orders.md, ticket 7): tabs with counts,
// search, dates and CSV export. Everything runs inside withBusiness, so row-level
// security limits it to the current business; columns are named, never session_id.
import { and, desc, eq, gte, ilike, lt, or, sql, type SQL } from "drizzle-orm";
import { withBusiness } from "@/lib/tenancy";
import { likePattern } from "@/modules/catalog/rules";
import { ordersPerPage, readOrderSearch, type OrderListQuery } from "./list-query";
import { formatOrderNumber, orderStatuses, type OrderStatus } from "./rules";
import { orders } from "./schema";

export type OrderListRow = {
  id: string;
  number: string;
  status: OrderStatus;
  source: "guest" | "business";
  customerName: string;
  shopName: string | null;
  customerPhone: string;
  method: "pickup" | "delivery";
  priceListName: string;
  itemCount: number;
  total: number;
  submittedAt: Date;
};

type Filters = Omit<OrderListQuery, "tab" | "page">;

/** Search and date conditions, shared by the list, the counts and the export. */
function filterConditions(businessId: string, filters: Filters, timeZone: string): SQL[] {
  // Row-level security already limits rows to the business; this says so in the
  // query too, and lets the planner use the (business_id, status, submitted_at) index.
  const conditions: SQL[] = [eq(orders.businessId, businessId)];
  if (filters.search) {
    const search = readOrderSearch(filters.search);
    const pattern = likePattern(search.text);
    const matches = [ilike(orders.customerName, pattern), ilike(orders.shopName, pattern)];
    if (search.number !== null) matches.push(eq(orders.number, search.number));
    if (search.phoneDigits)
      matches.push(ilike(orders.customerPhone, likePattern(search.phoneDigits)));
    conditions.push(or(...matches)!);
  }
  // Days are the business's days: from its midnight to the next.
  if (filters.from) {
    conditions.push(
      gte(orders.submittedAt, sql`(${filters.from}::date)::timestamp at time zone ${timeZone}`),
    );
  }
  if (filters.to) {
    conditions.push(
      lt(orders.submittedAt, sql`(${filters.to}::date + 1)::timestamp at time zone ${timeZone}`),
    );
  }
  return conditions;
}

const columns = {
  id: orders.id,
  number: orders.number,
  prefix: orders.numberPrefix,
  status: orders.status,
  source: orders.source,
  customerName: orders.customerName,
  shopName: orders.shopName,
  customerPhone: orders.customerPhone,
  method: orders.deliveryMethod,
  priceListName: orders.priceListName,
  total: orders.total,
  submittedAt: orders.submittedAt,
  // Written out: inside a subquery Drizzle would leave the outer columns unqualified.
  itemCount: sql<number>`(select count(*)::int from order_items i
    where i.business_id = "orders"."business_id" and i.order_id = "orders"."id")`,
};

type Selected = {
  id: string;
  number: number;
  prefix: string;
  status: OrderStatus;
  source: "guest" | "business";
  customerName: string;
  shopName: string | null;
  customerPhone: string;
  method: "pickup" | "delivery";
  priceListName: string;
  total: number;
  submittedAt: Date;
  itemCount: number;
};

function toRow(row: Selected): OrderListRow {
  const { prefix, number, ...rest } = row;
  return { ...rest, number: formatOrderNumber(prefix, number), itemCount: Number(row.itemCount) };
}

/** One page of orders for the tab and filters, newest first, and how many match. */
export async function listOrders(
  businessId: string,
  userId: string,
  query: OrderListQuery,
  timeZone: string,
): Promise<{ rows: OrderListRow[]; total: number; counts: Record<OrderStatus | "all", number> }> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const filters = filterConditions(businessId, query, timeZone);
    const inTab = query.tab === "all" ? filters : [...filters, eq(orders.status, query.tab)];
    const [rows, countRows] = await Promise.all([
      tx
        .select(columns)
        .from(orders)
        .where(and(...inTab))
        .orderBy(desc(orders.submittedAt), desc(orders.number))
        .limit(ordersPerPage)
        .offset((query.page - 1) * ordersPerPage),
      tx
        .select({ status: orders.status, count: sql<number>`count(*)::int` })
        .from(orders)
        .where(and(...filters))
        .groupBy(orders.status),
    ]);
    const counts = Object.fromEntries([...orderStatuses, "all"].map((key) => [key, 0])) as Record<
      OrderStatus | "all",
      number
    >;
    for (const row of countRows) {
      counts[row.status] = Number(row.count);
      counts.all += Number(row.count);
    }
    return { rows: (rows as Selected[]).map(toRow), total: counts[query.tab], counts };
  });
}

/** Pending orders, for the sidebar pill. */
export async function countPendingOrders(businessId: string, userId: string): Promise<number> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(orders)
      .where(and(eq(orders.businessId, businessId), eq(orders.status, "pending")));
    return Number(row?.count ?? 0);
  });
}

export const maxExportOrders = 5000;

/** Every order for the tab and filters, up to the export limit, newest first. */
export async function exportOrders(
  businessId: string,
  userId: string,
  query: OrderListQuery,
  timeZone: string,
): Promise<{ rows: OrderListRow[]; truncated: boolean }> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const filters = filterConditions(businessId, query, timeZone);
    const inTab = query.tab === "all" ? filters : [...filters, eq(orders.status, query.tab)];
    const rows = await tx
      .select(columns)
      .from(orders)
      .where(and(...inTab))
      .orderBy(desc(orders.submittedAt), desc(orders.number))
      .limit(maxExportOrders + 1);
    return {
      rows: (rows.slice(0, maxExportOrders) as Selected[]).map(toRow),
      truncated: rows.length > maxExportOrders,
    };
  });
}
