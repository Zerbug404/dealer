import { and, eq, sql } from "drizzle-orm";
import { NotFoundError, withBusiness } from "@/lib/tenancy";
import { priceLists, tradeAccess } from "./schema";

// The seller's side of trade access (docs/specs/M3-pricing.md): open requests,
// approve with a price list, decline. Owners only; the database refuses anyone
// else and every move the status rules forbid (migration 0014).

export type TradeRequestRow = {
  id: string;
  buyerName: string;
  buyerType: string;
  buyerCity: string;
  buyerWhatsapp: string;
  message: string | null;
  requestedAt: Date;
};

/** The most open requests the page shows at once. */
export const tradeRequestPageSize = 200;

/** The list is not one of this business's lists besides Retail. */
export class UnknownTradeListError extends Error {
  constructor() {
    super("Unknown price list");
    this.name = "UnknownTradeListError";
  }
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Open requests, newest first, with each buyer's name, type, city and WhatsApp number. */
export function listTradeRequests(businessId: string, userId: string): Promise<TradeRequestRow[]> {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const rows = await tx.execute<{
        id: string;
        name: string;
        business_type: string;
        city: string;
        whatsapp: string;
        message: string | null;
        requested_at: string | Date;
      }>(sql`
        select t.id, b.name, b.business_type, b.city, b.whatsapp, t.message, t.requested_at
        from trade_access t
        join app.trade_buyers() b on b.id = t.buyer_business_id
        where t.business_id = ${businessId} and t.status = 'requested'
        order by t.requested_at desc, t.id
        limit ${tradeRequestPageSize}
      `);
      return rows.map((row) => ({
        id: row.id,
        buyerName: row.name,
        buyerType: row.business_type,
        buyerCity: row.city,
        buyerWhatsapp: row.whatsapp,
        message: row.message,
        requestedAt: new Date(row.requested_at),
      }));
    },
    { requireRole: "owner" },
  );
}

/** How many requests wait for a decision (the sidebar count). Owners only. */
export async function countOpenTradeRequests(businessId: string, userId: string) {
  const [row] = await withBusiness(
    businessId,
    userId,
    ({ tx }) =>
      tx
        .select({ open: sql<number>`count(*)::int` })
        .from(tradeAccess)
        .where(and(eq(tradeAccess.businessId, businessId), eq(tradeAccess.status, "requested"))),
    { requireRole: "owner" },
  );
  return row?.open ?? 0;
}

/**
 * Approves an open request with one of the business's lists besides Retail.
 * NotFoundError when there is no such open request; UnknownTradeListError when the
 * list is not one of this business's trade lists.
 */
export function approveTradeRequest(
  businessId: string,
  userId: string,
  requestId: string,
  priceListId: string,
): Promise<void> {
  if (!uuidPattern.test(requestId)) return Promise.reject(new NotFoundError());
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
        .set({ status: "approved", priceListId })
        .where(
          and(
            eq(tradeAccess.businessId, businessId),
            eq(tradeAccess.id, requestId),
            eq(tradeAccess.status, "requested"),
          ),
        )
        .returning({ id: tradeAccess.id });
      if (rows.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}

/** Declines an open request. NotFoundError when there is no such open request. */
export function declineTradeRequest(
  businessId: string,
  userId: string,
  requestId: string,
): Promise<void> {
  if (!uuidPattern.test(requestId)) return Promise.reject(new NotFoundError());
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const rows = await tx
        .update(tradeAccess)
        .set({ status: "declined" })
        .where(
          and(
            eq(tradeAccess.businessId, businessId),
            eq(tradeAccess.id, requestId),
            eq(tradeAccess.status, "requested"),
          ),
        )
        .returning({ id: tradeAccess.id });
      if (rows.length === 0) throw new NotFoundError();
    },
    { requireRole: "owner" },
  );
}
