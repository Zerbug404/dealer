// The buyer's bill (docs/specs/M5-billing.md, ticket 7), read through app.bill_by_token
// by anyone holding the order link. It returns buyer-safe fields only: no payments,
// references, void reasons or internal notes.
import { sql } from "drizzle-orm";
import { withGuest } from "@/lib/tenancy";
import { orderTokenPattern } from "@/modules/orders/order-link";
import type { BillDocument, BillDocumentLine } from "./bill-document";
import { formatBillNumber } from "./rules";
import type { BillBuyer, BillLabel, BillSeller, PaymentStatus } from "./schema";

type Row = {
  number: string | number;
  number_prefix: string;
  label: BillLabel;
  issued_at: string | Date;
  seller: BillSeller | string;
  buyer: BillBuyer | string;
  footer: string | null;
  currency: string;
  vat_rate_bp: number;
  subtotal: string | number;
  discount: string | number;
  delivery_fee: string | number;
  vat: string | number;
  total: string | number;
  paid_total: string | number;
  payment_status: PaymentStatus;
  voided_at: string | Date | null;
  store_time_zone: string;
  lines: BillDocumentLine[] | string;
};

const json = <T>(value: T | string): T =>
  typeof value === "string" ? (JSON.parse(value) as T) : value;

/** The bill of the order with this link token, or null when it has none. */
export async function getBillByToken(
  token: string,
  orderNumber: string | null,
): Promise<BillDocument | null> {
  if (!orderTokenPattern.test(token)) return null;
  const rows = await withGuest(({ tx }) =>
    tx.execute<Row>(sql`select * from app.bill_by_token(${token})`),
  );
  const row = rows[0];
  if (!row) return null;
  return {
    number: formatBillNumber(row.number_prefix, Number(row.number)),
    orderNumber,
    label: row.label,
    issuedAt: new Date(row.issued_at),
    timeZone: row.store_time_zone,
    seller: json(row.seller),
    buyer: json(row.buyer),
    footer: row.footer,
    currency: row.currency.trim(),
    vatRateBp: Number(row.vat_rate_bp),
    subtotal: Number(row.subtotal),
    discount: Number(row.discount),
    deliveryFee: Number(row.delivery_fee),
    vat: Number(row.vat),
    total: Number(row.total),
    paidTotal: Number(row.paid_total),
    paymentStatus: row.payment_status,
    voided: row.voided_at !== null,
    lines: json(row.lines).map((line) => ({
      productName: line.productName,
      variantLabel: line.variantLabel ?? "",
      sku: line.sku,
      unitPrice: Number(line.unitPrice),
      quantity: Number(line.quantity),
      lineTotal: Number(line.lineTotal),
    })),
  };
}
