// The people and businesses behind a business's orders (docs/specs/M6-launch.md, ticket
// 7): guests, one per WhatsApp number, and buying businesses. Owners only, as on the
// Customers page. A guest whose details were deleted has no number and is not listed.
import { sql } from "drizzle-orm";
import { withBusiness } from "@/lib/tenancy";

export type OrderCustomer = {
  /** The buying business; null for a guest. */
  buyerBusinessId: string | null;
  source: "guest" | "business";
  /** From their newest order, like the shop, number and address. */
  name: string;
  shopName: string | null;
  phone: string;
  /** Where their newest delivery went; null when they only picked up. */
  address: string | null;
  orders: number;
  /** Pending and confirmed orders. */
  openOrders: number;
  /** Cents, confirmed and completed orders only: what the Overview calls sales. */
  confirmedTotal: number;
  firstOrderAt: Date;
  lastOrderAt: Date;
};

/** Declined, cancelled and unanswered orders bring no money, so they are left out. */
const confirmedTotal = sql`coalesce(sum(o.total)
  filter (where o.status in ('confirmed', 'completed')), 0)`;

/** The most guests the Customers page shows at once. */
export const guestPageSize = 200;

/** Customers by their orders, newest order first. */
export function listOrderCustomers(
  businessId: string,
  userId: string,
  {
    guestsOnly = false,
    phone,
    limit,
  }: { guestsOnly?: boolean; /** Digits: only this number. */ phone?: string; limit: number },
): Promise<OrderCustomer[]> {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const rows = await tx.execute<{
        buyer_business_id: string | null;
        source: OrderCustomer["source"];
        name: string;
        shop_name: string | null;
        phone: string;
        address: string | null;
        orders: number;
        open_orders: number;
        confirmed_total: string;
        first_order_at: string | Date;
        last_order_at: string | Date;
      }>(sql`
        select o.buyer_business_id, o.source,
          (array_agg(o.customer_name order by o.submitted_at desc))[1] as name,
          (array_agg(o.shop_name order by o.submitted_at desc))[1] as shop_name,
          (array_agg(o.customer_phone order by o.submitted_at desc))[1] as phone,
          (array_agg(o.delivery_address order by o.submitted_at desc)
            filter (where o.delivery_address is not null))[1] as address,
          count(*)::int as orders,
          count(*) filter (where o.status in ('pending', 'confirmed'))::int as open_orders,
          ${confirmedTotal} as confirmed_total,
          min(o.submitted_at) as first_order_at, max(o.submitted_at) as last_order_at
        from orders o
        where o.business_id = ${businessId} and o.customer_phone <> ''
          ${guestsOnly ? sql`and o.source = 'guest'` : sql``}
          ${phone ? sql`and o.customer_phone = ${phone}` : sql``}
        group by o.source, o.buyer_business_id,
          case when o.buyer_business_id is null then o.customer_phone end
        order by last_order_at desc, phone
        limit ${limit}`);
      return rows.map((row) => ({
        buyerBusinessId: row.buyer_business_id,
        source: row.source,
        name: row.name,
        shopName: row.shop_name,
        phone: row.phone,
        address: row.address,
        orders: Number(row.orders),
        openOrders: Number(row.open_orders),
        confirmedTotal: Number(row.confirmed_total),
        firstOrderAt: new Date(row.first_order_at),
        lastOrderAt: new Date(row.last_order_at),
      }));
    },
    { requireRole: "owner" },
  );
}

/** How many guests have ordered, by WhatsApp number, and whether anyone has at all. */
export function countOrderCustomers(
  businessId: string,
  userId: string,
): Promise<{ guests: number; any: boolean }> {
  return withBusiness(
    businessId,
    userId,
    async ({ tx }) => {
      const [row] = await tx.execute<{ guests: number; any: boolean }>(sql`
        select count(distinct o.customer_phone) filter (where o.source = 'guest')::int as guests,
          count(*) > 0 as any
        from orders o
        where o.business_id = ${businessId} and o.customer_phone <> ''`);
      return { guests: Number(row?.guests ?? 0), any: row?.any === true };
    },
    { requireRole: "owner" },
  );
}

export type BuyerFigures = {
  /** Every order they sent, whatever became of it. */
  orders: number;
  /** Cents, as in OrderCustomer. */
  confirmedTotal: number;
  lastOrderAt: Date;
};

/**
 * What each of these buying businesses ordered from this one, by buyer business id.
 * A buyer without orders is not in the map. Owners only.
 */
export async function figuresByBuyer(
  businessId: string,
  userId: string,
  buyerBusinessIds: string[],
): Promise<Map<string, BuyerFigures>> {
  if (buyerBusinessIds.length === 0) return new Map();
  const rows = await withBusiness(
    businessId,
    userId,
    ({ tx }) =>
      tx.execute<{
        buyer_business_id: string;
        orders: number;
        confirmed_total: string;
        last_order_at: string | Date;
      }>(sql`
        select o.buyer_business_id, count(*)::int as orders, ${confirmedTotal} as confirmed_total,
          max(o.submitted_at) as last_order_at
        from orders o
        where o.business_id = ${businessId} and o.buyer_business_id in ${buyerBusinessIds}
        group by o.buyer_business_id`),
    { requireRole: "owner" },
  );
  return new Map(
    rows.map((row) => [
      row.buyer_business_id,
      {
        orders: Number(row.orders),
        confirmedTotal: Number(row.confirmed_total),
        lastOrderAt: new Date(row.last_order_at),
      },
    ]),
  );
}
