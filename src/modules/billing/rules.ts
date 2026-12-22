// Pure billing rules (client-safe): VAT and totals, bill numbers, payment status and
// balance (docs/specs/M5-billing.md). The database keeps the same arithmetic in
// db/migrations/0019_bills.sql, and a test checks that both agree.

import { maxCents } from "@/lib/money";
import type { BillLabel, PaymentStatus } from "./schema";

/** The default VAT rate when a business turns VAT on: 18 %, in basis points. */
export const defaultVatRateBp = 1_800;

export type BillAmounts = {
  subtotal: number;
  discount: number;
  deliveryFee: number;
  /** 0 when VAT is off. */
  vatRateBp: number;
};

/**
 * VAT added on top of the taxable amount (subtotal − discount + delivery), rounded
 * half up to the cent once. Integers only.
 */
export function vatOn(taxable: number, rateBp: number): number {
  if (!Number.isSafeInteger(taxable) || taxable < 0) {
    throw new RangeError(`Not a valid amount in cents: ${taxable}`);
  }
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > 10_000) {
    throw new RangeError(`Not a valid VAT rate in basis points: ${rateBp}`);
  }
  // taxable stays below 10^13 and the rate at most 10^4, so the product is safe.
  return Math.floor((taxable * rateBp + 5_000) / 10_000);
}

/** A bill's VAT and total from the order's amounts, as app.issue_bill computes them. */
export function billTotals({ subtotal, discount, deliveryFee, vatRateBp }: BillAmounts) {
  if (discount > subtotal) throw new RangeError("Discount is more than the subtotal");
  const taxable = subtotal - discount + deliveryFee;
  const vat = vatOn(taxable, vatRateBp);
  return { taxable, vat, total: taxable + vat };
}

/** "HL-B00007": the order prefix, B for bill, and at least 5 digits. */
export function formatBillNumber(prefix: string, number: number): string {
  return `${prefix}-B${String(number).padStart(5, "0")}`;
}

/** What a business calls its bills, in titles ("Invoice") and in sentences ("invoice"). */
export const billLabelWords: Record<BillLabel, { title: string; word: string }> = {
  bill: { title: "Bill", word: "bill" },
  invoice: { title: "Invoice", word: "invoice" },
};

/** Unpaid, part paid or paid, from the sum of the bill's payments that are not void. */
export function paymentStatus(paidTotal: number, total: number): PaymentStatus {
  if (paidTotal >= total) return "paid";
  return paidTotal === 0 ? "unpaid" : "part_paid";
}

export const paymentStatusLabels: Record<PaymentStatus, string> = {
  unpaid: "Unpaid",
  part_paid: "Part paid",
  paid: "Paid",
};

/** What is still owed on a bill; never below zero. */
export function balanceOf(paidTotal: number, total: number): number {
  return Math.max(total - paidTotal, 0);
}

/**
 * Checks a payment the person is about to record: a whole number of cents, more than
 * zero, and no more than the balance. Returns an error message, or null when valid.
 */
export function paymentProblem(amount: number, balance: number): string | null {
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > maxCents) {
    return "Enter an amount more than zero.";
  }
  if (balance === 0) return "This bill is paid.";
  if (amount > balance) return "Enter no more than the balance.";
  return null;
}
