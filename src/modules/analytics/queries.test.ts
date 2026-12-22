import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, createBusiness } from "@/test/tenancy";
import { countEvents, eventsByDay, funnelCounts, topProductEvents } from "./queries";

// Range counts of storefront events (docs/specs/M5-billing.md, ticket 8). "Now" is
// 22 Dec 2026, 5:30 PM in Colombo: the last 7 days start at 15 Dec 18:30 UTC.
const range = { days: 7, timeZone: "Asia/Colombo", now: new Date("2026-12-22T12:00:00Z") } as const;

async function event(
  businessId: string,
  kind: string,
  occurredAt: string,
  productId: string | null = null,
) {
  await admin().execute(sql`insert into analytics_events
      (business_id, session_id, kind, occurred_at, product_id)
    values (${businessId}, ${randomUUID()}, ${kind}, ${occurredAt}::timestamptz, ${productId})`);
}

async function product(businessId: string, name: string) {
  const id = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name)
    values (${id}, ${businessId}, ${name})`);
  return id;
}

describe("countEvents", () => {
  it("counts one kind in the range and the period before, by day in the time zone", async () => {
    const a = await createBusiness({ name: "Visits" });
    await event(a.businessId, "visit", "2026-12-15T18:30:00Z");
    await event(a.businessId, "visit", "2026-12-22T18:29:59Z");
    await event(a.businessId, "visit", "2026-12-22T18:30:00Z");
    await event(a.businessId, "visit", "2026-12-15T18:29:59Z");
    await event(a.businessId, "visit", "2026-12-08T18:29:59Z");
    await event(a.businessId, "checkout_started", "2026-12-20T10:00:00Z");
    expect(await countEvents(a.businessId, a.userId, "visit", range)).toEqual({
      current: 2,
      previous: 1,
    });
  });

  it("never counts another business's events", async () => {
    const a = await createBusiness({ name: "Mine" });
    const b = await createBusiness({ name: "Theirs" });
    await event(b.businessId, "visit", "2026-12-20T10:00:00Z");
    expect(await countEvents(a.businessId, a.userId, "visit", range)).toEqual({
      current: 0,
      previous: 0,
    });
    await expect(countEvents(b.businessId, a.userId, "visit", range)).rejects.toThrow();
  });
});

describe("eventsByDay, funnelCounts and topProductEvents", () => {
  it("groups by day in the time zone, counts every funnel step and ranks products", async () => {
    const a = await createBusiness({ name: "Funnel" });
    const lamp = await product(a.businessId, "Desk lamp");
    const bulb = await product(a.businessId, "LED bulb");
    const gone = await product(a.businessId, "Old fan");
    // 15 Dec 18:30 UTC is 16 Dec 00:00 in Colombo: the first day of the range.
    await event(a.businessId, "visit", "2026-12-15T18:30:00Z");
    await event(a.businessId, "visit", "2026-12-16T18:29:59Z");
    await event(a.businessId, "visit", "2026-12-22T10:00:00Z");
    await event(a.businessId, "visit", "2026-12-15T18:29:59Z");
    for (const at of ["2026-12-17T10:00:00Z", "2026-12-18T10:00:00Z", "2026-12-19T10:00:00Z"]) {
      await event(a.businessId, "product_view", at, lamp);
    }
    await event(a.businessId, "product_view", "2026-12-19T10:00:00Z", bulb);
    await event(a.businessId, "product_view", "2026-12-19T10:00:00Z", gone);
    await event(a.businessId, "product_view", "2026-12-19T10:00:00Z", gone);
    await event(a.businessId, "product_view", "2026-12-10T10:00:00Z", bulb);
    await event(a.businessId, "add_to_cart", "2026-12-19T11:00:00Z", bulb);
    await event(a.businessId, "checkout_started", "2026-12-19T11:05:00Z");
    await event(a.businessId, "order_submitted", "2026-12-19T11:06:00Z");
    await admin().execute(sql`delete from products where id = ${gone}`);

    expect(Object.fromEntries(await eventsByDay(a.businessId, a.userId, "visit", range))).toEqual({
      "2026-12-16": 2,
      "2026-12-22": 1,
    });
    expect(await funnelCounts(a.businessId, a.userId, range)).toEqual({
      visit: 3,
      product_view: 6,
      add_to_cart: 1,
      checkout_started: 1,
      order_submitted: 1,
      order_confirmed: 0,
    });
    expect(await topProductEvents(a.businessId, a.userId, "product_view", range)).toEqual([
      { productId: lamp, name: "Desk lamp", count: 3 },
      { productId: bulb, name: "LED bulb", count: 1 },
    ]);
    expect(await topProductEvents(a.businessId, a.userId, "add_to_cart", range)).toEqual([
      { productId: bulb, name: "LED bulb", count: 1 },
    ]);
  });

  it("never counts another business's events", async () => {
    const a = await createBusiness({ name: "Quiet" });
    const b = await createBusiness({ name: "Busy" });
    const theirs = await product(b.businessId, "Their lamp");
    await event(b.businessId, "product_view", "2026-12-20T10:00:00Z", theirs);
    expect((await eventsByDay(a.businessId, a.userId, "product_view", range)).size).toBe(0);
    expect((await funnelCounts(a.businessId, a.userId, range)).product_view).toBe(0);
    expect(await topProductEvents(a.businessId, a.userId, "product_view", range)).toEqual([]);
    await expect(funnelCounts(b.businessId, a.userId, range)).rejects.toThrow();
  });
});
