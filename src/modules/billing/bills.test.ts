import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { billForOrder, getBill, issueBill } from "./bills";
import { order } from "@/test/orders";

// Issuing and reading bills (docs/specs/M5-billing.md, ticket 4).

describe("issuing a bill", () => {
  it("numbers it, copies the order and is found from the order", async () => {
    const a = await createBusiness({ name: "Lanka Lighting" });
    const { id } = await order(a, { deliveryFee: 350_00, discount: 100_00 });
    const staff = await addMember(a.businessId, "staff");
    const issued = await issueBill(a.businessId, staff, id);
    expect(issued).toEqual({ ok: true, id: expect.any(String), number: "LA-B00001" });
    if (!issued.ok) return;

    const bill = await getBill(a.businessId, a.userId, issued.id);
    expect(bill).toMatchObject({
      orderId: id,
      number: "LA-B00001",
      label: "bill",
      currency: "LKR",
      buyer: { name: "Nimal Perera", shop: "Nimal Stores", address: "12 Main Street, Kandy" },
      subtotal: 203_996,
      discount: 100_00,
      deliveryFee: 350_00,
      vat: 0,
      total: 203_996 + 350_00 - 100_00,
      paidTotal: 0,
      paymentStatus: "unpaid",
      voided: false,
    });
    expect(bill!.lines.map((line) => [line.productName, line.quantity, line.lineTotal])).toEqual([
      ["Lamp", 2, 200_000],
      ["Bulb", 12, 3_996],
    ]);
    expect(await billForOrder(a.businessId, staff, id)).toEqual({
      id: issued.id,
      number: "LA-B00001",
      label: "bill",
      total: bill!.total,
      paidTotal: 0,
      paymentStatus: "unpaid",
      voided: false,
    });
  });

  it("says why it cannot issue one", async () => {
    const a = await createBusiness({ name: "Refusals" });
    const pending = await order(a, { status: "pending" });
    expect(await issueBill(a.businessId, a.userId, pending.id)).toEqual({
      ok: false,
      reason: "not-billable",
    });
    const confirmed = await order(a);
    expect((await issueBill(a.businessId, a.userId, confirmed.id)).ok).toBe(true);
    expect(await issueBill(a.businessId, a.userId, confirmed.id)).toEqual({
      ok: false,
      reason: "exists",
    });
    expect(await issueBill(a.businessId, a.userId, randomUUID())).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await issueBill(a.businessId, a.userId, "not-an-id")).toEqual({
      ok: false,
      reason: "not-found",
    });
    expect(await billForOrder(a.businessId, a.userId, pending.id)).toBeNull();
  });

  it("stays inside the business", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    const theirs = await order(b);
    expect(await issueBill(a.businessId, a.userId, theirs.id)).toEqual({
      ok: false,
      reason: "not-found",
    });
    const issued = await issueBill(b.businessId, b.userId, theirs.id);
    if (!issued.ok) throw new Error("not issued");
    expect(await getBill(a.businessId, a.userId, issued.id)).toBeNull();
    expect(await billForOrder(a.businessId, a.userId, theirs.id)).toBeNull();
    await expect(getBill(b.businessId, a.userId, issued.id)).rejects.toThrow();
    const [row] = await admin().execute<{ count: number }>(
      sql`select count(*)::int as count from bills where business_id = ${b.businessId}`,
    );
    expect(row!.count).toBe(1);
  });
});
