import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, createBusiness } from "@/test/tenancy";
import { order } from "@/test/orders";
import { issueBill } from "./bills";
import { countOpenBills, listBills } from "./bills-list";
import { parseBillListQuery } from "./list-query";
import { recordPayment } from "./payments";

// The bills list (docs/specs/M5-billing.md, ticket 6).

const today = new Date().toISOString().slice(0, 10);

async function bill(business: Awaited<ReturnType<typeof createBusiness>>) {
  const placed = await order(business);
  const issued = await issueBill(business.businessId, business.userId, placed.id);
  if (!issued.ok) throw new Error("not issued");
  return { orderId: placed.id, billId: issued.id };
}

describe("listBills", () => {
  it("counts each tab, keeps void bills under All only and searches", async () => {
    const a = await createBusiness({ name: "List Traders" });
    const unpaid = await bill(a);
    const part = await bill(a);
    const paid = await bill(a);
    const voided = await bill(a);
    const pay = (billId: string, amount: number) =>
      recordPayment(a.businessId, a.userId, {
        billId,
        amount,
        method: "cash",
        paidOn: today,
        reference: "",
      });
    await pay(part.billId, 100);
    await pay(paid.billId, 203_996);
    await admin().execute(sql`update orders set status = 'cancelled', cancel_reason = 'Gone'
      where id = ${voided.orderId}`);

    const all = await listBills(a.businessId, a.userId, parseBillListQuery({ status: "all" }));
    expect(all.counts).toEqual({ unpaid: 1, part_paid: 1, paid: 1, all: 4 });
    expect(all.rows.map((row) => row.number)).toEqual([
      "LI-B00004",
      "LI-B00003",
      "LI-B00002",
      "LI-B00001",
    ]);
    expect(all.rows[0]).toMatchObject({ voided: true, balance: 0, customerName: "Nimal Perera" });
    expect(all.rows[2]).toMatchObject({ status: "part_paid", balance: 203_996 - 100 });

    expect(await countOpenBills(a.businessId, a.userId)).toEqual({ unpaid: 1, partPaid: 1 });

    const unpaidTab = await listBills(a.businessId, a.userId, parseBillListQuery({}));
    expect(unpaidTab.rows.map((row) => row.id)).toEqual([unpaid.billId]);
    expect(unpaidTab.rows[0]!.orderNumber).toMatch(/^TB-\d{5}$/);

    const byBill = await listBills(
      a.businessId,
      a.userId,
      parseBillListQuery({ status: "all", q: "li-b00003" }),
    );
    expect(byBill.rows.map((row) => row.id)).toEqual([paid.billId]);
    const byOrder = await listBills(
      a.businessId,
      a.userId,
      parseBillListQuery({ status: "all", q: unpaidTab.rows[0]!.orderNumber }),
    );
    expect(byOrder.rows.map((row) => row.id)).toEqual([unpaid.billId]);
    const byName = await listBills(
      a.businessId,
      a.userId,
      parseBillListQuery({ status: "all", q: "nimal st" }),
    );
    expect(byName.total).toBe(4);
  });

  it("shows only the business's own bills", async () => {
    const a = await createBusiness({ name: "Mine" });
    const b = await createBusiness({ name: "Theirs" });
    await bill(b);
    const mine = await listBills(a.businessId, a.userId, parseBillListQuery({ status: "all" }));
    expect(mine).toEqual({
      rows: [],
      total: 0,
      counts: { unpaid: 0, part_paid: 0, paid: 0, all: 0 },
    });
    expect(await countOpenBills(a.businessId, a.userId)).toEqual({ unpaid: 0, partPaid: 0 });
    await expect(
      listBills(b.businessId, a.userId, parseBillListQuery({ status: "all" })),
    ).rejects.toThrow();
  });
});
