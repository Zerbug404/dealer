import { and, eq, sql } from "drizzle-orm";
import { NotFoundError, withBusiness } from "@/lib/tenancy";
import { likePattern } from "@/modules/catalog/rules";
import { priceLists, tradeAccess } from "./schema";
import { UnknownTradeListError } from "./trade-requests";

// The seller's customers (docs/specs/M3-pricing.md): approved buyers with their
// price list, and the declined and revoked records, so a buyer is never silently
// re-approved. Owners only; migration 0014 refuses anyone else and every move the
// status rules forbid.

export type CustomerFilter = "approved" | "ended";

export type CustomerRow = {
  id: string;
  buyerBusinessId: string;
  buyerName: string;
  buyerType: string;
  buyerCity: string;
  status: "approved" | "declined" | "revoked";
  priceListId: string | null;
  priceListName: string | null;
  decidedAt: Date;
};

/** The most customers the page shows at once. */
export const customerPageSize = 500;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Approved buyers by name, or declined and revoked records, latest answer first. */
export function listCustomers(
  businessId: string,
  userId: string,
  filter: CustomerFilter,
  limit = customerPageSize,
): Promise<CustomerRow[]> {
  const statuses = filter === "approved" ? sql`('approved')` : sql`('declined', 'revoked')`;
  const order =
    filter === "approved" ? sql`b.name collate "C", t.id` : sql`t.decided_at desc, t.id`;
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const rows = await tx.execute<{
        id: string;
        buyer_business_id: string;
        name: string;
        business_type: string;
        city: string;
        status: CustomerRow["status"];
        price_list_id: string | null;
        price_list_name: string | null;
        decided_at: string | Date;
      }>(sql`
        select t.id, t.buyer_business_id, b.name, b.business_type, b.city, t.status, t.price_list_id,
          l.name as price_list_name, t.decided_at
        from trade_access t
        join app.trade_buyers() b on b.id = t.buyer_business_id
        left join price_lists l on l.business_id = t.business_id and l.id = t.price_list_id
        where t.business_id = ${businessId} and t.status in ${statuses}
        order by ${order}
        limit ${limit}
      `);
      return rows.map((row) => ({
        id: row.id,
        buyerBusinessId: row.buyer_business_id,
        buyerName: row.name,
        buyerType: row.business_type,
        buyerCity: row.city,
        status: row.status,
        priceListId: row.price_list_id,
        priceListName: row.price_list_name,
        decidedAt: new Date(row.decided_at),
      }));
    },
    { requireRole: "owner" },
  );
}

/** Approved trade buyers by business name. Owners only. */
export function searchCustomers(
  businessId: string,
  userId: string,
  text: string,
  limit: number,
): Promise<{ id: string; name: string; priceListName: string | null }[]> {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const rows = await tx.execute<{ id: string; name: string; priceListName: string | null }>(sql`
        select t.id, b.name, l.name as "priceListName"
        from trade_access t
        join app.trade_buyers() b on b.id = t.buyer_business_id
        left join price_lists l on l.business_id = t.business_id and l.id = t.price_list_id
        where t.business_id = ${businessId} and t.status = 'approved'
          and b.name ilike ${likePattern(text)}
        order by b.name collate "C", t.id
        limit ${limit}`);
      return [...rows];
    },
    { requireRole: "owner" },
  );
}

/** Approved and ended counts, for the filter. Owners only. */
export async function countCustomers(businessId: string, userId: string) {
  const [row] = await withBusiness(
    businessId,
    userId,
    ({ tx }) =>
      tx
        .select({
          approved: sql<number>`count(*) filter (where ${tradeAccess.status} = 'approved')::int`,
          ended: sql<number>`count(*) filter (where ${tradeAccess.status} in ('declined', 'revoked'))::int`,
        })
        .from(tradeAccess)
        .where(eq(tradeAccess.businessId, businessId)),
    { requireRole: "owner" },
  );
  return { approved: row?.approved ?? 0, ended: row?.ended ?? 0 };
}

/** Approved buyers per price list id, for the Price lists page. Owners only. */
export async function countBuyersByList(
  businessId: string,
  userId: string,
): Promise<Map<string, number>> {
  const rows = await withBusiness(
    businessId,
    userId,
    ({ tx }) =>
      tx
        .select({ listId: tradeAccess.priceListId, buyers: sql<number>`count(*)::int` })
        .from(tradeAccess)
        .where(and(eq(tradeAccess.businessId, businessId), eq(tradeAccess.status, "approved")))
        .groupBy(tradeAccess.priceListId),
    { requireRole: "owner" },
  );
  return new Map(rows.flatMap((row) => (row.listId ? [[row.listId, row.buyers] as const] : [])));
}

/**
 * Moves an approved buyer to another of the business's lists besides Retail.
 * NotFoundError when there is no such approved buyer; UnknownTradeListError when
 * the list is not one of this business's trade lists.
 */
export function changeCustomerList(
  businessId: string,
  userId: string,
  accessId: string,
  priceListId: string,
): Promise<void> {
  if (!uuidPattern.test(accessId)) return Promise.reject(new NotFoundError());
  if (!uuidPattern.test(priceListId)) return Promise.reject(new UnknownTradeListError());
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const [list] = await tx
        .select({ id: priceLists.id })
        .from(priceLists)
        .where(
          and(
            eq(priceLists.businessId, businessId),
            eq(priceLists.id, priceListId),
            eq(priceLists.isRetail, false),
          ),
        )
        .for("share");
      if (!list) throw new UnknownTradeListError();
      const rows = await tx
        .update(tradeAccess)
        .set({ priceListId })
        .where(
          and(
            eq(tradeAccess.businessId, businessId),
            eq(tradeAccess.id, accessId),
            eq(tradeAccess.status, "approved"),
          ),
        )
        .returning({ id: tradeAccess.id });
      if (rows.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}

/** Revokes an approved buyer. NotFoundError when there is no such approved buyer. */
export function revokeCustomer(
  businessId: string,
  userId: string,
  accessId: string,
): Promise<void> {
  if (!uuidPattern.test(accessId)) return Promise.reject(new NotFoundError());
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const rows = await tx
        .update(tradeAccess)
        .set({ status: "revoked", priceListId: null })
        .where(
          and(
            eq(tradeAccess.businessId, businessId),
            eq(tradeAccess.id, accessId),
            eq(tradeAccess.status, "approved"),
          ),
        )
        .returning({ id: tradeAccess.id });
      if (rows.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}
