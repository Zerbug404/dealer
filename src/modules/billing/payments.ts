// Payments against a bill (docs/specs/M5-billing.md, ticket 5). Members record and
// void them; nothing is ever deleted. The balance read here gives a clear message;
// the database trigger checks it again under a lock on the bill (app.check_payment),
// so two people paying at once can never pass the total.
import { and, asc, eq, sql } from "drizzle-orm";
import type { Transaction } from "@/lib/db";
import { withBusiness } from "@/lib/tenancy";
import type { PaymentInput } from "./payment-input";
import { balanceOf, paymentProblem } from "./rules";
import { bills, payments, type PaymentMethod } from "./schema";

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type Payment = {
  id: string;
  amount: number;
  method: PaymentMethod;
  paidOn: string;
  reference: string | null;
  recordedBy: string | null;
  createdAt: Date;
  voidedAt: Date | null;
  voidedBy: string | null;
  voidReason: string | null;
};

export type PaymentOutcome =
  | { ok: true }
  | {
      ok: false;
      reason:
        "not-found" | "void-bill" | "paid" | "amount" | "date" | "already-void" | "balance-changed";
      message?: string;
    };

/** A bill's payments, oldest first, voided ones included. Members. */
export async function listPayments(businessId: string, userId: string, billId: string) {
  if (!uuidPattern.test(billId)) return [];
  return withBusiness(businessId, userId, ({ tx }) =>
    tx
      .select({
        id: payments.id,
        amount: payments.amount,
        method: payments.method,
        paidOn: payments.paidOn,
        reference: payments.reference,
        recordedBy: payments.recordedBy,
        createdAt: payments.createdAt,
        voidedAt: payments.voidedAt,
        voidedBy: payments.voidedBy,
        voidReason: payments.voidReason,
      })
      .from(payments)
      .where(and(eq(payments.businessId, businessId), eq(payments.billId, billId)))
      .orderBy(asc(payments.createdAt), asc(payments.id)),
  );
}

async function readBill(tx: Transaction, businessId: string, where: ReturnType<typeof eq>) {
  const [bill] = await tx
    .select({
      id: bills.id,
      total: bills.total,
      paidTotal: bills.paidTotal,
      voidedAt: bills.voidedAt,
    })
    .from(bills)
    .where(and(eq(bills.businessId, businessId), where));
  return bill ?? null;
}

async function insertPayment(
  tx: Transaction,
  businessId: string,
  input: Omit<PaymentInput, "reference"> & { reference: string | null },
): Promise<PaymentOutcome> {
  try {
    // Only the granted columns (0019_bills.sql); the trigger sets the rest.
    await tx.transaction((inner) =>
      inner.execute(sql`insert into payments
          (business_id, bill_id, amount, method, paid_on, reference)
        values (${businessId}, ${input.billId}, ${input.amount}, ${input.method},
          ${input.paidOn}::date, ${input.reference})`),
    );
    return { ok: true };
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    const { message } = (cause ?? {}) as { message?: string };
    if (message === "payment date out of range") return { ok: false, reason: "date" };
    if (message === "payment is more than the balance") return { ok: false, reason: "amount" };
    if (message === "a void bill takes no payments") return { ok: false, reason: "void-bill" };
    throw error;
  }
}

/** Records a payment of at most the balance on a bill that is not void. Members. */
export function recordPayment(
  businessId: string,
  userId: string,
  input: PaymentInput,
): Promise<PaymentOutcome> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const bill = await readBill(tx, businessId, eq(bills.id, input.billId));
    if (!bill) return { ok: false, reason: "not-found" };
    if (bill.voidedAt) return { ok: false, reason: "void-bill" };
    const balance = balanceOf(bill.paidTotal, bill.total);
    if (balance === 0) return { ok: false, reason: "paid" };
    const problem = paymentProblem(input.amount, balance);
    if (problem) return { ok: false, reason: "amount", message: problem };
    return insertPayment(tx, businessId, {
      ...input,
      reference: input.reference === "" ? null : input.reference,
    });
  });
}

/**
 * Records the whole balance of the order's bill as one payment ("Mark paid" on the
 * order panel). `paidOn` is today in the business's time zone.
 */
export function markOrderPaid(
  businessId: string,
  userId: string,
  orderId: string,
  method: PaymentMethod,
  paidOn: string,
  /** The balance the member was shown; nothing is recorded if it has changed. */
  expectedBalance: number,
): Promise<PaymentOutcome> {
  if (!uuidPattern.test(orderId)) return Promise.resolve({ ok: false, reason: "not-found" });
  return withBusiness(businessId, userId, async ({ tx }) => {
    const bill = await readBill(tx, businessId, eq(bills.orderId, orderId));
    if (!bill) return { ok: false, reason: "not-found" };
    if (bill.voidedAt) return { ok: false, reason: "void-bill" };
    const balance = balanceOf(bill.paidTotal, bill.total);
    if (balance === 0) return { ok: false, reason: "paid" };
    if (balance !== expectedBalance) return { ok: false, reason: "balance-changed" };
    const outcome = await insertPayment(tx, businessId, {
      billId: bill.id,
      amount: balance,
      method,
      paidOn,
      reference: null,
    });
    // Someone paid meanwhile: the trigger saw a smaller balance.
    return !outcome.ok && outcome.reason === "amount"
      ? { ok: false, reason: "balance-changed" }
      : outcome;
  });
}

/** Voids a payment with a reason; it stays listed. Members. */
export function voidPayment(
  businessId: string,
  userId: string,
  paymentId: string,
  reason: string,
): Promise<PaymentOutcome> {
  if (!uuidPattern.test(paymentId)) return Promise.resolve({ ok: false, reason: "not-found" });
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [current] = await tx
      .select({ voidedAt: payments.voidedAt })
      .from(payments)
      .where(and(eq(payments.businessId, businessId), eq(payments.id, paymentId)))
      .for("update");
    if (!current) return { ok: false, reason: "not-found" };
    if (current.voidedAt) return { ok: false, reason: "already-void" };
    // Only the reason: the trigger sets when and by whom.
    await tx.execute(sql`update payments set void_reason = ${reason}
      where business_id = ${businessId} and id = ${paymentId}`);
    return { ok: true };
  });
}
