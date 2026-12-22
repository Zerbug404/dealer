import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { order } from "@/test/orders";
import { admin, createBusiness } from "@/test/tenancy";
import { dailyOrderTotals, orderTotals, recentOrders, topSellingProducts } from "./overview";

// The Overview's order numbers (docs/specs/M5-billing.md, ticket 8). "Now" is fixed at
// 22 Dec 2026, 5:30 PM in Colombo, so the last 7 days start at 16 Dec 00:00 Colombo
// (15 Dec 18:30 UTC) and the period before at 9 Dec 00:00 Colombo (8 Dec 18:30 UTC).
const range = { days: 7, timeZone: "Asia/Colombo", now: new Date("2026-12-22T12:00:00Z") } as const;
const total = 2 * 1_000_00 + 12 * 333;

async function at(id: string, submitted: string, confirmed: string | null) {
  await admin().execute(sql`update orders set submitted_at = ${submitted}::timestamptz,
    confirmed_at = ${confirmed}::timestamptz where id = ${id}`);
}

describe("orderTotals", () => {
  it("sums sales by confirmation day and counts orders by submission day in the time zone", async () => {
    const a = await createBusiness({ name: "Totals" });
    const first = await order(a);
    await at(first.id, "2026-12-15T18:00:00Z", "2026-12-15T18:30:00Z");
    const before = await order(a, { status: "completed" });
    await at(before.id, "2026-12-15T10:00:00Z", "2026-12-15T18:29:59Z");
    const old = await order(a);
    await at(old.id, "2026-12-08T18:29:59Z", "2026-12-08T18:29:59Z");
    const pending = await order(a, { status: "pending" });
    await at(pending.id, "2026-12-22T18:29:59Z", null);
    const cancelled = await order(a, { status: "cancelled" });
    await at(cancelled.id, "2026-12-20T10:00:00Z", "2026-12-20T11:00:00Z");

    expect(Object.fromEntries(await dailyOrderTotals(a.businessId, a.userId, range))).toEqual({
      // Confirmed 16 Dec 00:00 Colombo, but submitted 15 Dec 11:30 PM (before the range).
      "2026-12-16": { sales: total, orders: 0 },
      // The cancelled order counts as placed, not as a sale.
      "2026-12-20": { sales: 0, orders: 1 },
      // 11:59:59 PM on the last day.
      "2026-12-22": { sales: 0, orders: 1 },
    });
    expect(await orderTotals(a.businessId, a.userId, range)).toEqual({
      sales: { current: total, previous: total },
      orders: { current: 2, previous: 2 },
      anyOrders: true,
    });
    const b = await createBusiness({ name: "Empty" });
    expect(await orderTotals(b.businessId, b.userId, range)).toEqual({
      sales: { current: 0, previous: 0 },
      orders: { current: 0, previous: 0 },
      anyOrders: false,
    });
  });

  it("never counts another business's orders", async () => {
    const a = await createBusiness({ name: "Ours" });
    const b = await createBusiness({ name: "Others" });
    const theirs = await order(b);
    await at(theirs.id, "2026-12-20T10:00:00Z", "2026-12-20T11:00:00Z");
    expect((await orderTotals(a.businessId, a.userId, range)).anyOrders).toBe(false);
    expect(await recentOrders(a.businessId, a.userId)).toEqual([]);
    expect((await dailyOrderTotals(a.businessId, a.userId, range)).size).toBe(0);
    expect(await topSellingProducts(a.businessId, a.userId, range)).toEqual([]);
    await expect(orderTotals(b.businessId, a.userId, range)).rejects.toThrow();
  });
});

describe("recentOrders and topSellingProducts", () => {
  it("lists the newest five and ranks sold products by value in the range", async () => {
    const a = await createBusiness({ name: "Ranks" });
    const ids: string[] = [];
    for (let day = 10; day <= 15; day += 1) {
      const placed = await order(a);
      ids.push(placed.id);
      await at(placed.id, `2026-12-${day + 4}T08:00:00Z`, `2026-12-${day + 4}T09:00:00Z`);
    }
    const recent = await recentOrders(a.businessId, a.userId);
    expect(recent.map((row) => row.id)).toEqual(ids.slice(1).reverse());
    expect(recent[0]).toMatchObject({
      number: "TB-00006",
      customerName: "Nimal Perera",
      shopName: "Nimal Stores",
      priceListName: "Retail",
      trade: false,
      status: "confirmed",
      total,
    });
    // Confirmed on 16 to 19 Dec (Colombo) count; 14 and 15 Dec fall before the range.
    expect(await topSellingProducts(a.businessId, a.userId, range)).toEqual([
      { name: "Lamp", quantity: 8, value: 800_000 },
      { name: "Bulb", quantity: 48, value: 15_984 },
    ]);
  });
});
