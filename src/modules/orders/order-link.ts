// The buyer's order page at /o/{token} and the Purchases list (docs/specs/M4-orders.md,
// ticket 6). They read through definer functions that return buyer-safe fields only:
// app.open_order for the link, which leaves out what the visitor may not see (decision 0030),
// app.my_purchases for members of the
// buyer business, app.my_own_purchases for the person who ordered. None runs with a store or business context.
import { sql, type SQL } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { withGuest, withUser } from "@/lib/tenancy";
import type { OrderVisitor } from "./order-visitor";
import { formatOrderNumber, type OrderStatus } from "./rules";

/** The 43-character URL-safe token the database makes for each order. */
export const orderTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export type OrderLinkLine = {
  productName: string;
  variantLabel: string | null;
  quantity: number;
  /** Null for an order from before units were kept. */
  unit: string | null;
  /** Null when the order's amounts are left out. */
  unitPrice: number | null;
  lineTotal: number | null;
};

/** How someone with the link alone can open the full order; null when only the seller can. */
export type WayIn = "number" | "sign_in" | null;

export type OrderLinkView = {
  shown: true;
  /** Who opened the full order; null for the short view. */
  viewer: "buyer" | "seller" | null;
  wayIn: WayIn;
  /** For the seller, to open the order in their workspace. */
  orderId: string | null;
  number: string;
  status: OrderStatus;
  storeName: string;
  storeSlug: string;
  /** The store's current WhatsApp number (digits), or null when it has none. */
  storeWhatsapp: string | null;
  timeZone: string;
  /** The first letter of the buyer's name; null once their details were deleted. */
  customerInitial: string | null;
  /** Only in the full order. */
  customer: {
    name: string;
    phone: string;
    shopName: string | null;
    method: "pickup" | "delivery";
    address: string | null;
    note: string | null;
  } | null;
  /** In the full order, and in the short view of an order at Retail prices without a discount. */
  amounts: {
    priceListLabel: string;
    delivery: boolean;
    subtotal: number;
    deliveryFee: number;
    discount: number;
    total: number;
  } | null;
  /** The reason the store gave, for a declined or cancelled order. Only in the full order. */
  reason: string | null;
  submittedAt: Date;
  /** When the order reached its current status, for orders past pending. */
  decidedAt: Date | null;
  lines: OrderLinkLine[];
};

/** A suspended seller's order, for someone with the link alone: only the way in. */
export type ClosedOrder = { shown: false; viewer: null; wayIn: WayIn };

type Row = {
  viewer: "buyer" | "seller" | null;
  way_in: WayIn;
  shown: boolean;
  amounts_shown: boolean;
  order_id: string | null;
  number: string | number;
  number_prefix: string;
  status: OrderStatus;
  store_name: string;
  store_slug: string;
  store_whatsapp: string | null;
  store_time_zone: string;
  customer_initial: string | null;
  customer_name: string;
  customer_phone: string;
  shop_name: string | null;
  delivery_method: "pickup" | "delivery";
  delivery_address: string | null;
  note: string | null;
  price_list_label: string;
  subtotal: string | number;
  delivery_fee: string | number;
  discount: string | number;
  total: string | number;
  decline_reason: string | null;
  cancel_reason: string | null;
  submitted_at: string | Date;
  confirmed_at: string | Date | null;
  completed_at: string | Date | null;
  declined_at: string | Date | null;
  cancelled_at: string | Date | null;
  lines: OrderLinkLine[] | string;
};

const toDate = (value: string | Date | null) => (value === null ? null : new Date(value));
const toNumber = (value: number | null) => (value === null ? null : Number(value));

/** Runs as the visitor: the database works out what they may see from who they are. */
export function asVisitor<T>(
  visitor: OrderVisitor,
  fn: (context: { tx: Transaction }) => Promise<T>,
): Promise<T> {
  return visitor.userId ? withUser(visitor.userId, fn) : withGuest(fn);
}

/** The order for a link as this visitor may see it, or null for a malformed or unknown link. */
export async function openOrder(
  token: string,
  visitor: OrderVisitor,
): Promise<OrderLinkView | ClosedOrder | null> {
  if (!orderTokenPattern.test(token)) return null;
  const rows = await asVisitor(visitor, ({ tx }) =>
    tx.execute<Row>(sql`select * from app.open_order(${token}, ${visitor.browserHash})`),
  );
  const row = rows[0];
  if (!row) return null;
  if (!row.shown) return { shown: false, viewer: null, wayIn: row.way_in };
  const decided: Partial<Record<OrderStatus, string | Date | null>> = {
    confirmed: row.confirmed_at,
    completed: row.completed_at,
    declined: row.declined_at,
    cancelled: row.cancelled_at,
  };
  const lines: OrderLinkLine[] = typeof row.lines === "string" ? JSON.parse(row.lines) : row.lines;
  return {
    shown: true,
    viewer: row.viewer,
    wayIn: row.way_in,
    orderId: row.order_id,
    number: formatOrderNumber(row.number_prefix, Number(row.number)),
    status: row.status,
    storeName: row.store_name,
    storeSlug: row.store_slug,
    storeWhatsapp: row.store_whatsapp?.replace(/\D/g, "") || null,
    timeZone: row.store_time_zone,
    customerInitial: row.customer_initial,
    customer: row.viewer
      ? {
          name: row.customer_name,
          phone: row.customer_phone,
          shopName: row.shop_name,
          method: row.delivery_method,
          address: row.delivery_address,
          note: row.note,
        }
      : null,
    amounts: row.amounts_shown
      ? {
          priceListLabel: row.price_list_label,
          delivery: row.delivery_method === "delivery",
          subtotal: Number(row.subtotal),
          deliveryFee: Number(row.delivery_fee),
          discount: Number(row.discount),
          total: Number(row.total),
        }
      : null,
    reason: row.decline_reason ?? row.cancel_reason,
    submittedAt: new Date(row.submitted_at),
    decidedAt: toDate(decided[row.status] ?? null),
    lines: lines.map((line) => ({
      ...line,
      quantity: Number(line.quantity),
      unit: line.unit ?? null,
      unitPrice: toNumber(line.unitPrice),
      lineTotal: toNumber(line.lineTotal),
    })),
  };
}

export type Purchase = {
  token: string;
  number: string;
  status: OrderStatus;
  storeName: string;
  total: number;
  submittedAt: Date;
};

export const purchasesPageSize = 50;

type PurchaseRow = {
  token: string;
  number: string | number;
  number_prefix: string;
  status: OrderStatus;
  store_name: string;
  total: string | number;
  submitted_at: string | Date;
  total_count: string | number;
};

/**
 * A page of the orders a business placed with other stores, newest first. Empty
 * unless the person is a member of that business (the database checks).
 */
export async function listPurchases(
  userId: string,
  buyerBusinessId: string,
  page: number,
): Promise<{ purchases: Purchase[]; total: number }> {
  return purchasePage(
    userId,
    page,
    (offset) =>
      sql`select * from app.my_purchases(${buyerBusinessId}::uuid, ${purchasesPageSize}, ${offset})`,
  );
}

/**
 * A page of the orders a person placed for themselves, not for a business, newest
 * first. Orders placed for a business stay in that business's purchases.
 */
export async function listOwnPurchases(
  userId: string,
  page: number,
): Promise<{ purchases: Purchase[]; total: number }> {
  return purchasePage(
    userId,
    page,
    (offset) => sql`select * from app.my_own_purchases(${purchasesPageSize}, ${offset})`,
  );
}

async function purchasePage(
  userId: string,
  page: number,
  query: (offset: number) => SQL,
): Promise<{ purchases: Purchase[]; total: number }> {
  const offset = (Math.max(1, Math.floor(page)) - 1) * purchasesPageSize;
  if (offset > 100_000) return { purchases: [], total: 0 };
  const rows = await withUser(userId, ({ tx }) => tx.execute<PurchaseRow>(query(offset)));
  return {
    purchases: rows.map((row) => ({
      token: row.token,
      number: formatOrderNumber(row.number_prefix, Number(row.number)),
      status: row.status,
      storeName: row.store_name,
      total: Number(row.total),
      submittedAt: new Date(row.submitted_at),
    })),
    total: rows.length > 0 ? Number(rows[0]!.total_count) : 0,
  };
}
