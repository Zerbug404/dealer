import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { order } from "@/test/orders";
import { getBill, issueBill } from "./bills";
import { paymentInput, voidInput } from "./payment-input";
import { listPayments, markOrderPaid, recordPayment, voidPayment } from "./payments";

// Recording and voiding payments (docs/specs/M5-billing.md, ticket 5).

async function billed(name: string) {
  const business = await createBusiness({ name });
  const placed = await order(business);
  const issued = await issueBill(business.businessId, business.userId, placed.id);
  if (!issued.ok) throw new Error("not issued");
  return { business, orderId: placed.id, billId: issued.id };
}

const today = new Date().toISOString().slice(0, 10);
const cash = (billId: string, amount: number) => ({
  billId,
  amount,
  method: "cash" as const,
  paidOn: today,
  reference: "",
});

describe("payments", () => {
  it("move the status from unpaid to part paid to paid, and voids move it back", async () => {
    const { business, billId } = await billed("Pay Traders");
    const staff = await addMember(business.businessId, "staff");
    const total = (await getBill(business.businessId, staff, billId))!.total;

    expect(await recordPayment(business.businessId, staff, cash(billId, 1_000_00))).toEqual({
      ok: true,
    });
    expect(await getBill(business.businessId, staff, billId)).toMatchObject({
      paidTotal: 1_000_00,
      paymentStatus: "part_paid",
    });
    expect(await recordPayment(business.businessId, staff, cash(billId, total))).toMatchObject({
      ok: false,
      reason: "amount",
      message: "Enter no more than the balance.",
    });
    expect(await recordPayment(business.businessId, staff, cash(billId, total - 1_000_00))).toEqual(
      { ok: true },
    );
    expect((await getBill(business.businessId, staff, billId))!.paymentStatus).toBe("paid");
    expect(await recordPayment(business.businessId, staff, cash(billId, 1))).toEqual({
      ok: false,
      reason: "paid",
    });

    const [first] = await listPayments(business.businessId, staff, billId);
    expect(first).toMatchObject({ amount: 1_000_00, method: "cash", recordedBy: staff });
    expect(await voidPayment(business.businessId, staff, first!.id, "Typed twice")).toEqual({
      ok: true,
    });
    expect(await voidPayment(business.businessId, staff, first!.id, "Again")).toEqual({
      ok: false,
      reason: "already-void",
    });
    const listed = await listPayments(business.businessId, staff, billId);
    expect(listed).toHaveLength(2);
    expect(listed[0]).toMatchObject({ voidReason: "Typed twice", voidedBy: staff });
    expect(await getBill(business.businessId, staff, billId)).toMatchObject({
      paidTotal: total - 1_000_00,
      paymentStatus: "part_paid",
    });
  });

  it("mark an order paid with its whole balance", async () => {
    const { business, orderId, billId } = await billed("Mark Traders");
    await recordPayment(business.businessId, business.userId, cash(billId, 500));
    const total = (await getBill(business.businessId, business.userId, billId))!.total;
    expect(
      await markOrderPaid(business.businessId, business.userId, orderId, "cash", today, total),
    ).toEqual({ ok: false, reason: "balance-changed" });
    expect(
      await markOrderPaid(
        business.businessId,
        business.userId,
        orderId,
        "bank_transfer",
        today,
        total - 500,
      ),
    ).toEqual({ ok: true });
    const bill = await getBill(business.businessId, business.userId, billId);
    expect(bill).toMatchObject({ paidTotal: bill!.total, paymentStatus: "paid" });
    expect(
      await markOrderPaid(business.businessId, business.userId, orderId, "cash", today, 1),
    ).toEqual({ ok: false, reason: "paid" });
    const unbilled = await order(business);
    expect(
      await markOrderPaid(business.businessId, business.userId, unbilled.id, "cash", today, 1),
    ).toEqual({ ok: false, reason: "not-found" });
  });

  it("refuse void bills and dates out of range", async () => {
    const { business, orderId, billId } = await billed("Void Traders");
    expect(
      await recordPayment(business.businessId, business.userId, {
        ...cash(billId, 100),
        paidOn: "2999-01-01",
      }),
    ).toEqual({ ok: false, reason: "date" });
    await admin().execute(sql`update orders set status = 'cancelled', cancel_reason = 'Gone'
      where id = ${orderId}`);
    expect(await recordPayment(business.businessId, business.userId, cash(billId, 100))).toEqual({
      ok: false,
      reason: "void-bill",
    });
  });

  it("stay inside the business", async () => {
    const a = await createBusiness({ name: "A" });
    const { business: b, orderId, billId } = await billed("B");
    await recordPayment(b.businessId, b.userId, cash(billId, 100));
    const [theirs] = await listPayments(b.businessId, b.userId, billId);
    expect(await recordPayment(a.businessId, a.userId, cash(billId, 100))).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await voidPayment(a.businessId, a.userId, theirs!.id, "No")).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await markOrderPaid(a.businessId, a.userId, orderId, "cash", today, 100)).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await listPayments(a.businessId, a.userId, billId)).toEqual([]);
    expect(await voidPayment(a.businessId, a.userId, randomUUID(), "No")).toMatchObject({
      ok: false,
    });
    expect((await listPayments(b.businessId, b.userId, billId))[0]!.voidedAt).toBeNull();
  });
});

describe("payment input", () => {
  it("reads rupees as cents and tidies the reference", () => {
    const id = randomUUID();
    expect(
      paymentInput.parse({
        billId: id,
        amount: "Rs 2,500.50",
        method: "bank_transfer",
        paidOn: "2026-12-22",
        reference: "  BOC\u202E 123 ",
      }),
    ).toEqual({
      billId: id,
      amount: 2_500_50,
      method: "bank_transfer",
      paidOn: "2026-12-22",
      reference: "BOC 123",
    });
    const base = { billId: id, method: "cash", paidOn: "2026-12-22", reference: "" };
    expect(paymentInput.safeParse({ ...base, amount: "0" }).success).toBe(false);
    expect(paymentInput.safeParse({ ...base, amount: "abc" }).success).toBe(false);
    expect(paymentInput.safeParse({ ...base, amount: "1", paidOn: "2026-13-40" }).success).toBe(
      false,
    );
    expect(paymentInput.safeParse({ ...base, amount: "1", method: "crypto" }).success).toBe(false);
    expect(paymentInput.safeParse({ ...base, amount: "1", paidOn: "2026-02-30" }).success).toBe(
      false,
    );
    expect(paymentInput.safeParse({ ...base, amount: "1", paidOn: "1999-12-31" }).success).toBe(
      false,
    );
    expect(voidInput.safeParse({ paymentId: id, reason: "  " }).success).toBe(false);
  });
});
