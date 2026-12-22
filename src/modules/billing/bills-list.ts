// The seller's bills list (docs/specs/M5-billing.md, ticket 6): payment tabs with
// counts and search. Bills copy the order number and buyer, so nothing here reads
// another module's tables. Void bills are owed nothing, so they show under All only.
import { and, desc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import { withBusiness } from "@/lib/tenancy";
import { likePattern } from "@/modules/catalog/rules";
import { formatOrderNumber } from "@/modules/orders/rules";
import { billsPerPage, readBillSearch, type BillListQuery, type BillTab } from "./list-query";
import { balanceOf, formatBillNumber } from "./rules";
import { bills, paymentStatuses, type PaymentStatus } from "./schema";

export type BillListRow = {
  id: string;
  number: string;
  orderId: string;
  orderNumber: string;
  customerName: string;
  shopName: string | null;
  issuedAt: Date;
  total: number;
  balance: number;
  status: PaymentStatus;
  voided: boolean;
};

function searchCondition(search: string): SQL | null {
  if (!search) return null;
  const read = readBillSearch(search);
  const pattern = likePattern(read.text);
  const matches: SQL[] = [
    ilike(sql`${bills.buyer} ->> 'name'`, pattern),
    ilike(sql`${bills.buyer} ->> 'shop'`, pattern),
  ];
  if (read.billNumber !== null) matches.push(eq(bills.number, read.billNumber));
  if (read.orderNumber !== null) matches.push(eq(bills.orderNumber, read.orderNumber));
  return or(...matches)!;
}

/** One page of bills for the tab and search, newest first, with counts per tab. Members. */
export function listBills(
  businessId: string,
  userId: string,
  query: BillListQuery,
): Promise<{ rows: BillListRow[]; total: number; counts: Record<BillTab, number> }> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const search = searchCondition(query.search);
    const base = [eq(bills.businessId, businessId), ...(search ? [search] : [])];
    const inTab =
      query.tab === "all"
        ? base
        : [...base, isNull(bills.voidedAt), eq(bills.paymentStatus, query.tab)];
    const [rows, countRows] = await Promise.all([
      tx
        .select({
          id: bills.id,
          number: bills.number,
          prefix: bills.numberPrefix,
          orderId: bills.orderId,
          orderNumber: bills.orderNumber,
          orderPrefix: bills.orderPrefix,
          buyer: bills.buyer,
          issuedAt: bills.issuedAt,
          total: bills.total,
          paidTotal: bills.paidTotal,
          status: bills.paymentStatus,
          voidedAt: bills.voidedAt,
        })
        .from(bills)
        .where(and(...inTab))
        .orderBy(desc(bills.issuedAt), desc(bills.number))
        .limit(billsPerPage)
        .offset((query.page - 1) * billsPerPage),
      tx
        .select({
          status: bills.paymentStatus,
          voided: sql<boolean>`${bills.voidedAt} is not null`,
          count: sql<number>`count(*)::int`,
        })
        .from(bills)
        .where(and(...base))
        .groupBy(bills.paymentStatus, sql`${bills.voidedAt} is not null`),
    ]);
    const counts = Object.fromEntries([...paymentStatuses, "all"].map((key) => [key, 0])) as Record<
      BillTab,
      number
    >;
    for (const row of countRows) {
      if (!row.voided) counts[row.status] += Number(row.count);
      counts.all += Number(row.count);
    }
    return {
      rows: rows.map((row) => ({
        id: row.id,
        number: formatBillNumber(row.prefix, row.number),
        orderId: row.orderId,
        orderNumber: formatOrderNumber(row.orderPrefix, row.orderNumber),
        customerName: row.buyer.name,
        shopName: row.buyer.shop ?? null,
        issuedAt: row.issuedAt,
        total: row.total,
        balance: row.voidedAt ? 0 : balanceOf(row.paidTotal, row.total),
        status: row.status,
        voided: row.voidedAt !== null,
      })),
      total: counts[query.tab],
      counts,
    };
  });
}

/** Bills still owed money (not void), for the Overview and the notification bell. */
export function countOpenBills(
  businessId: string,
  userId: string,
): Promise<{ unpaid: number; partPaid: number }> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({
        unpaid: sql<number>`(count(*) filter (where ${bills.paymentStatus} = 'unpaid'))::int`,
        partPaid: sql<number>`(count(*) filter (where ${bills.paymentStatus} = 'part_paid'))::int`,
      })
      .from(bills)
      .where(and(eq(bills.businessId, businessId), isNull(bills.voidedAt)));
    return { unpaid: Number(row?.unpaid ?? 0), partPaid: Number(row?.partPaid ?? 0) };
  });
}
