// Bills for the seller (docs/specs/M5-billing.md, ticket 4). Only app.issue_bill
// writes bills (0019_bills.sql); everything here reads through withBusiness, and an
// id from a request is always looked up inside the current business.
import { and, asc, eq, sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { withBusiness } from "@/lib/tenancy";
import { formatBillNumber } from "./rules";
import { formatOrderNumber } from "@/modules/orders/rules";
import { billItems, bills, type BillBuyer, type BillLabel, type BillSeller } from "./schema";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type BillLine = {
  id: string;
  productName: string;
  variantLabel: string;
  sku: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  unit: string | null;
};

export type Bill = {
  id: string;
  orderId: string;
  number: string;
  /** The order's number, copied onto the bill at issue. */
  orderNumber: string;
  label: BillLabel;
  issuedAt: Date;
  seller: BillSeller;
  buyer: BillBuyer;
  footer: string | null;
  currency: string;
  vatRateBp: number;
  subtotal: number;
  discount: number;
  deliveryFee: number;
  vat: number;
  total: number;
  paidTotal: number;
  paymentStatus: "unpaid" | "part_paid" | "paid";
  voided: boolean;
  lines: BillLine[];
};

/** Why a bill could not be issued; the database decides (app.issue_bill). */
export type IssueOutcome =
  | { ok: true; id: string; number: string }
  | { ok: false; reason: "not-found" | "not-billable" | "exists" };

/** Issues the next bill for a confirmed or completed order. Members. */
export async function issueBill(
  businessId: string,
  userId: string,
  orderId: string,
): Promise<IssueOutcome> {
  if (!uuidPattern.test(orderId)) return { ok: false, reason: "not-found" };
  return withBusiness(businessId, userId, async ({ tx }) => {
    // A savepoint, so a refusal leaves the transaction usable and we can say why.
    try {
      const [row] = await tx.transaction((inner) =>
        inner.execute<{ bill_id: string; bill_number: number; bill_prefix: string }>(
          sql`select * from app.issue_bill(${orderId}::uuid)`,
        ),
      );
      return {
        ok: true as const,
        id: row!.bill_id,
        number: formatBillNumber(row!.bill_prefix, Number(row!.bill_number)),
      };
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
      const { code, message } = (cause ?? {}) as { code?: string; message?: string };
      // Only the refusals app.issue_bill raises itself; any other failure is unexpected.
      const refusal = `${code}: ${message}`;
      if (refusal === "P0002: order not found" || code === "42501") {
        return { ok: false as const, reason: "not-found" as const };
      }
      if (refusal === "23514: only a confirmed or completed order can be billed") {
        return { ok: false as const, reason: "not-billable" as const };
      }
      if (refusal === "23505: this order already has a bill") {
        return { ok: false as const, reason: "exists" as const };
      }
      throw error;
    }
  });
}

/** One bill with its lines, or null when it is not this business's. Members. */
export async function getBill(
  businessId: string,
  userId: string,
  billId: string,
): Promise<Bill | null> {
  if (!uuidPattern.test(billId)) return null;
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({
        id: bills.id,
        orderId: bills.orderId,
        number: bills.number,
        prefix: bills.numberPrefix,
        orderNumber: bills.orderNumber,
        orderPrefix: bills.orderPrefix,
        label: bills.label,
        issuedAt: bills.issuedAt,
        seller: bills.seller,
        buyer: bills.buyer,
        footer: bills.footer,
        currency: bills.currency,
        vatRateBp: bills.vatRateBp,
        subtotal: bills.subtotal,
        discount: bills.discount,
        deliveryFee: bills.deliveryFee,
        vat: bills.vat,
        total: bills.total,
        paidTotal: bills.paidTotal,
        paymentStatus: bills.paymentStatus,
        voidedAt: bills.voidedAt,
      })
      .from(bills)
      .where(and(eq(bills.businessId, businessId), eq(bills.id, billId)));
    if (!row) return null;
    const lines = await tx
      .select({
        id: billItems.id,
        productName: billItems.productName,
        variantLabel: billItems.variantLabel,
        sku: billItems.sku,
        unitPrice: billItems.unitPrice,
        quantity: billItems.quantity,
        lineTotal: billItems.lineTotal,
        unit: billItems.unit,
      })
      .from(billItems)
      .where(and(eq(billItems.businessId, businessId), eq(billItems.billId, billId)))
      .orderBy(asc(billItems.position));
    const { prefix, voidedAt, orderPrefix, ...rest } = row;
    return {
      ...rest,
      number: formatBillNumber(prefix, row.number),
      orderNumber: formatOrderNumber(orderPrefix, row.orderNumber),
      currency: row.currency.trim(),
      voided: voidedAt !== null,
      lines,
    };
  });
}

/** The bill of an order, if it has one: for the order panel and the WhatsApp share. */
export async function billForOrder(businessId: string, userId: string, orderId: string) {
  if (!uuidPattern.test(orderId)) return null;
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({
        id: bills.id,
        number: bills.number,
        prefix: bills.numberPrefix,
        label: bills.label,
        total: bills.total,
        paidTotal: bills.paidTotal,
        paymentStatus: bills.paymentStatus,
        voidedAt: bills.voidedAt,
      })
      .from(bills)
      .where(and(eq(bills.businessId, businessId), eq(bills.orderId, orderId)));
    if (!row) return null;
    return {
      id: row.id,
      number: formatBillNumber(row.prefix, row.number),
      label: row.label,
      total: row.total,
      paidTotal: row.paidTotal,
      paymentStatus: row.paymentStatus,
      voided: row.voidedAt !== null,
    };
  });
}

/**
 * Clears the buyer on the bills of a guest's orders, in the caller's transaction, after
 * their orders (migration 0022). Owners only; the database checks.
 */
export async function deleteGuestBillDetails(tx: Transaction, phone: string): Promise<number> {
  const [row] = await tx.execute<{ changed: number }>(
    sql`select app.delete_guest_bill_details(${phone}) as changed`,
  );
  return Number(row?.changed ?? 0);
}
