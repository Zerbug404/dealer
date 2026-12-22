import { describe, expect, it } from "vitest";
import { order } from "@/test/orders";
import { createBusiness } from "@/test/tenancy";
import { getBillByToken } from "./bill-link";
import { issueBill } from "./bills";
import { recordPayment } from "./payments";

// The buyer's bill by order link (docs/specs/M5-billing.md, ticket 7).
describe("getBillByToken", () => {
  it("reads the bill of the order with the token, and nothing for other tokens", async () => {
    const a = await createBusiness({ name: "Link Lighting" });
    const placed = await order(a, { deliveryFee: 500_00 });
    expect(await getBillByToken(placed.token, "TB-00001")).toBeNull();
    const issued = await issueBill(a.businessId, a.userId, placed.id);
    if (!issued.ok) throw new Error("not issued");
    await recordPayment(a.businessId, a.userId, {
      billId: issued.id,
      amount: 1_000_00,
      method: "bank_transfer",
      paidOn: new Date().toISOString().slice(0, 10),
      reference: "SECRET-REF",
    });

    const bill = await getBillByToken(placed.token, "TB-00001");
    expect(bill).toMatchObject({
      number: "LI-B00001",
      orderNumber: "TB-00001",
      label: "bill",
      timeZone: "Asia/Colombo",
      buyer: { name: "Nimal Perera", shop: "Nimal Stores" },
      currency: "LKR",
      deliveryFee: 500_00,
      total: 203_996 + 500_00,
      paidTotal: 1_000_00,
      paymentStatus: "part_paid",
      voided: false,
    });
    expect(bill!.lines).toEqual([
      expect.objectContaining({ productName: "Lamp", quantity: 2, lineTotal: 200_000 }),
      expect.objectContaining({ productName: "Bulb", variantLabel: "", quantity: 12 }),
    ]);
    expect(JSON.stringify(bill)).not.toMatch(/SECRET-REF|bank_transfer/);

    const other = await order(a);
    expect(await getBillByToken(other.token, null)).toBeNull();
    expect(await getBillByToken(placed.token.slice(0, 42), null)).toBeNull();
    expect(await getBillByToken("not a token", null)).toBeNull();
  });
});
