// The buyer's order page at /o/{token} and the Purchases list (docs/specs/M4-orders.md,
// ticket 6). They read through definer functions that return buyer-safe fields only:
// app.order_by_token for anyone holding the link, app.my_purchases for members of the
// buyer business, app.my_own_purchases for the person who ordered. None runs with a store or business context.
import { sql, type SQL } from "drizzle-orm";
import { withGuest, withUser } from "@/lib/tenancy";
import { formatOrderNumber, type OrderStatus } from "./rules";

/** The 43-character URL-safe token the database makes for each order. */
export const orderTokenPattern = /^[A-Za-z0-9_-]{43}$/;

export type OrderLinkLine = {
  productName: string;
  variantLabel: string | null;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
};

export type OrderLinkView = {
  number: string;
  status: OrderStatus;
  storeName: string;
  storeSlug: string;
  /** The store's current WhatsApp number (digits), or null when it has none. */
  storeWhatsapp: string | null;
  timeZone: string;
  customerName: string;
  customerPhone: string;
  shopName: string | null;
  method: "pickup" | "delivery";
  address: string | null;
  note: string | null;
  priceListLabel: string;
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  currency: string;
  /** The reason the store gave, for a declined or cancelled order. */
  reason: string | null;
  submittedAt: Date;
  /** When the order reached its current status, for orders past pending. */
  decidedAt: Date | null;
  lines: OrderLinkLine[];
};

type Row = {
  number: string | number;
  number_prefix: string;
  status: OrderStatus;
  store_name: string;
  store_slug: string;
  store_whatsapp: string | null;
  store_time_zone: string;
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
  currency: string;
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

/** The order for a link, or null for a malformed or unknown token. */
export async function getOrderByToken(token: string): Promise<OrderLinkView | null> {
  if (!orderTokenPattern.test(token)) return null;
  const rows = await withGuest(({ tx }) =>
    tx.execute<Row>(sql`select * from app.order_by_token(${token})`),
  );
  const row = rows[0];
  if (!row) return null;
  const decided: Partial<Record<OrderStatus, string | Date | null>> = {
    confirmed: row.confirmed_at,
    completed: row.completed_at,
    declined: row.declined_at,
    cancelled: row.cancelled_at,
  };
  const lines = typeof row.lines === "string" ? JSON.parse(row.lines) : row.lines;
  return {
    number: formatOrderNumber(row.number_prefix, Number(row.number)),
    status: row.status,
    storeName: row.store_name,
    storeSlug: row.store_slug,
    storeWhatsapp: row.store_whatsapp?.replace(/\D/g, "") || null,
    timeZone: row.store_time_zone,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    shopName: row.shop_name,
    method: row.delivery_method,
    address: row.delivery_address,
    note: row.note,
    priceListLabel: row.price_list_label,
    subtotal: Number(row.subtotal),
    deliveryFee: Number(row.delivery_fee),
    discount: Number(row.discount),
    total: Number(row.total),
    currency: row.currency,
    reason:
      row.status === "declined"
        ? row.decline_reason
        : row.status === "cancelled"
          ? row.cancel_reason
          : null,
    submittedAt: new Date(row.submitted_at),
    decidedAt: toDate(decided[row.status] ?? null),
    lines: (lines as OrderLinkLine[]).map((line) => ({
      ...line,
      unitPrice: Number(line.unitPrice),
      quantity: Number(line.quantity),
      lineTotal: Number(line.lineTotal),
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
