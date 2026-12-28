import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { priceLists } from "@/modules/pricing/schema";
import { order } from "@/test/orders";
import { addMember, admin, createBusiness } from "@/test/tenancy";
import { parseOrderListQuery } from "./list-query";
import { countPendingOrders, listOrders, newestPendingOrders } from "./orders-list";
import { submitOrder } from "./submit";

// The seller's orders list (docs/specs/M4-orders.md, ticket 7): tabs, counts, search,
// dates and export, for the business's members only.

const session = vi.hoisted(() => ({ userId: null as string | null }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => {
    if (!session.userId) throw new Error("signed out");
    return { id: session.userId, email: "person@example.test" };
  },
}));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

beforeEach(() => {
  session.userId = null;
});

async function store(name: string, prefix: string) {
  const seller = await createBusiness({ name });
  await admin().execute(sql`update businesses set whatsapp = '+94771234567',
      settings = ${JSON.stringify({ checkout: { orderPrefix: prefix } })}::jsonb
    where id = ${seller.businessId}`);
  await admin()
    .insert(priceLists)
    .values({ businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true });
  const productId = randomUUID();
  const variantId = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name)
    values (${productId}, ${seller.businessId}, 'Desk lamp')`);
  await admin()
    .execute(sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
    values (${variantId}, ${seller.businessId}, ${productId}, ${`L-${variantId.slice(0, 6)}`}, 100000)`);
  return { ...seller, variantId };
}

async function place(s: Awaited<ReturnType<typeof store>>, name: string, phone = "94771234567") {
  const result = await submitOrder({
    userId: null,
    buyerBusinessId: null,
    storeSlug: s.slug,
    sessionId: randomUUID(),
    lines: [{ variantId: s.variantId, quantity: 1 }],
    details: { name, phone, shopName: "", method: "pickup", address: "", note: "" },
    expectedTotal: 100000,
  });
  if (result.outcome !== "created") throw new Error(result.outcome);
  return result;
}

const tz = "Asia/Colombo";
const query = (params: Record<string, string> = {}) => parseOrderListQuery(params);

describe("listOrders", () => {
  it("lists the tab's orders newest first with counts for every tab", async () => {
    const s = await store("Lanka Lighting", "LL");
    await place(s, "Nimal Perera");
    const second = await place(s, "Kamala Silva");
    await place(s, "Ruwan Fernando");
    await admin().execute(sql`update orders set status = 'confirmed' where id = ${second.orderId}`);

    const pending = await listOrders(s.businessId, s.userId, query(), tz);
    expect(pending.rows.map((row) => row.number)).toEqual(["LL-00003", "LL-00001"]);
    expect(pending.rows[0]).toMatchObject({
      customerName: "Ruwan Fernando",
      source: "guest",
      itemCount: 1,
      total: 100000,
      priceListName: "Retail",
    });
    expect(pending.counts).toMatchObject({ pending: 2, confirmed: 1, declined: 0, all: 3 });
    expect(pending.total).toBe(2);
    expect((await listOrders(s.businessId, s.userId, query({ status: "all" }), tz)).total).toBe(3);
    expect(await countPendingOrders(s.businessId, s.userId)).toBe(2);
  });

  it("searches by number, name and phone, and filters by the business's days", async () => {
    const s = await store("Lanka Lighting", "LL");
    await place(s, "Nimal Perera", "94771234567");
    await place(s, "Kamala 100% Silva", "94719876543");
    const all = (params: Record<string, string>) =>
      listOrders(s.businessId, s.userId, query({ status: "all", ...params }), tz).then((page) =>
        page.rows.map((row) => row.customerName),
      );
    expect(await all({ q: "LL-00002" })).toEqual(["Kamala 100% Silva"]);
    expect(await all({ q: "nimal" })).toEqual(["Nimal Perera"]);
    expect(await all({ q: "071 987" })).toEqual(["Kamala 100% Silva"]);
    expect(await all({ q: "100%" })).toEqual(["Kamala 100% Silva"]);
    expect(await all({ q: "%" })).toEqual(["Kamala 100% Silva"]);
    // An order placed at 23:30 in Colombo belongs to that day, not the next UTC one.
    await admin().execute(sql`update orders set submitted_at = '2026-12-20 18:00:00+00'
      where business_id = ${s.businessId} and number = 1`);
    expect(await all({ from: "2026-12-20", to: "2026-12-20" })).toEqual(["Nimal Perera"]);
    expect(await all({ from: "2026-12-21", to: "2026-12-21" })).toEqual([]);
  });

  it("shows another business's orders to nobody here", async () => {
    const a = await store("Lanka Lighting", "LL");
    const b = await store("Matara Traders", "MT");
    await place(a, "Nimal Perera");
    await place(b, "Kamala Silva");
    const staffId = await addMember(a.businessId, "staff");
    const staffView = await listOrders(a.businessId, staffId, query({ status: "all" }), tz);
    expect(staffView.rows.map((row) => row.number)).toEqual(["LL-00001"]);
    expect(staffView.counts.all).toBe(1);
    // A member of A cannot read B by passing B's id.
    await expect(listOrders(b.businessId, a.userId, query(), tz)).rejects.toThrow();
    await expect(countPendingOrders(b.businessId, a.userId)).rejects.toThrow();
  });

  it("gives the Overview only this business's pending orders, newest first", async () => {
    const a = await createBusiness({ name: "Lanka Lighting" });
    const b = await createBusiness({ name: "Matara Traders" });
    const staffId = await addMember(a.businessId, "staff");
    const first = await order(a, { status: "pending" });
    await order(a);
    await order(a, { status: "cancelled" });
    const second = await order(a, { status: "pending" });
    const third = await order(a, { status: "pending" });
    await order(b, { status: "pending" });

    const rows = await newestPendingOrders(a.businessId, staffId);
    expect(rows.map((row) => row.id)).toEqual([third.id, second.id, first.id]);
    expect(rows[0]).toMatchObject({ number: "TB-00005", status: "pending", itemCount: 2 });
    expect(await newestPendingOrders(a.businessId, a.userId, 2)).toHaveLength(2);
    await expect(newestPendingOrders(b.businessId, a.userId)).rejects.toThrow();
  });
});

describe("exportOrdersAction", () => {
  it("exports the filtered orders as text, for members only", async () => {
    const { exportOrdersAction } = await import("./list-actions");
    const a = await store("Lanka Lighting", "LL");
    const b = await store("Matara Traders", "MT");
    await place(a, '=HYPERLINK("x")');
    await place(b, "Kamala Silva");
    session.userId = a.userId;
    const result = await exportOrdersAction(a.slug, { status: "all" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.headers[0]).toBe("Order");
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]!.slice(0, 2)).toEqual(["LL-00001", "Pending"]);
    expect(result.rows[0]![3]).toBe('=HYPERLINK("x")'); // made inert by the CSV writer
    expect(result.rows[0]![10]).toBe("Rs 1,000");
    // Another business's slug, or a malformed filter, gives nothing.
    expect((await exportOrdersAction(b.slug, {})).ok).toBe(false);
    expect((await exportOrdersAction(a.slug, { status: "all", extra: 1 })).ok).toBe(false);
    expect((await exportOrdersAction(a.slug, { status: "deleted" })).ok).toBe(false);
    expect((await exportOrdersAction(a.slug, { from: "yesterday" })).ok).toBe(false);
  });
});
