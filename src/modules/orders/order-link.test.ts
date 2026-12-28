import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withBusiness } from "@/lib/tenancy";
import { priceLists } from "@/modules/pricing/schema";
import { addMember, admin, createBusiness, createUser } from "@/test/tenancy";
import { listOwnPurchases, listPurchases, openOrder } from "./order-link";
import { newBrowserSecret } from "./order-visitor";
import { submitOrder } from "./submit";

// The buyer's order page and Purchases (docs/specs/M4-orders.md, ticket 6): the link
// shows one order's buyer-safe fields; Purchases lists a business's own orders only.

async function store() {
  const seller = await createBusiness({ name: "Lanka Lighting" });
  await admin().execute(sql`update businesses set whatsapp = '+94771234567',
      time_zone = 'Asia/Dubai', settings = '{"checkout":{"delivery":true,"orderPrefix":"LL"}}'::jsonb where id = ${seller.businessId}`);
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

async function place(
  s: Awaited<ReturnType<typeof store>>,
  buyer: { userId: string; businessId?: string } | null = null,
  browserHash: string | null = null,
) {
  const result = await submitOrder({
    userId: buyer?.userId ?? null,
    buyerBusinessId: buyer?.businessId ?? null,
    storeSlug: s.slug,
    sessionId: randomUUID(),
    lines: [{ variantId: s.variantId, quantity: 2 }],
    details: {
      name: "Nimal Perera",
      phone: "94771234567",
      shopName: "",
      method: "delivery",
      address: "12 Temple Road, Kandy",
      note: "",
    },
    expectedTotal: 200000,
    browserHash,
  });
  if (result.outcome !== "created") throw new Error(result.outcome);
  return result;
}

const guest = { userId: null, browserHash: null };

describe("openOrder", () => {
  it("gives the seller the order with its lines and the store's time zone", async () => {
    const s = await store();
    const { token, orderId } = await place(s);
    const order = await openOrder(token!, { ...guest, userId: s.userId });
    expect(order).toEqual({
      shown: true,
      viewer: "seller",
      wayIn: null,
      orderId,
      number: "LL-00001",
      status: "pending",
      storeName: "Lanka Lighting",
      storeSlug: s.slug,
      storeWhatsapp: "94771234567",
      timeZone: "Asia/Dubai",
      customerInitial: "N",
      customer: {
        name: "Nimal Perera",
        phone: "94771234567",
        shopName: null,
        method: "delivery",
        address: "12 Temple Road, Kandy",
        note: null,
      },
      amounts: {
        priceListLabel: "Retail",
        delivery: true,
        subtotal: 200000,
        deliveryFee: 0,
        discount: 0,
        total: 200000,
      },
      reason: null,
      submittedAt: expect.any(Date),
      decidedAt: null,
      lines: [
        {
          productName: "Desk lamp",
          variantLabel: "",
          quantity: 2,
          unit: "piece",
          unitPrice: 100000,
          lineTotal: 200000,
        },
      ],
    });
  });

  it("gives someone with the link alone the short view, and the ordering browser the rest", async () => {
    const s = await store();
    const browser = newBrowserSecret();
    const placed = await place(s, null, browser.hash);
    expect(placed.recognised).toBe(true);
    const token = placed.token!;
    expect(await openOrder(token, guest)).toMatchObject({
      viewer: null,
      wayIn: "number",
      orderId: null,
      customer: null,
      customerInitial: "N",
      amounts: { total: 200000 },
    });
    expect(await openOrder(token, { ...guest, browserHash: browser.hash })).toMatchObject({
      viewer: "buyer",
      wayIn: null,
      customer: { name: "Nimal Perera" },
    });
    await admin().execute(sql`update orders set discount = 100, total = total - 100
      where token = ${token}`);
    expect(await openOrder(token, guest)).toMatchObject({
      amounts: null,
      lines: [{ productName: "Desk lamp", quantity: 2, unitPrice: null, lineTotal: null }],
    });
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${s.businessId}`,
    );
    expect(await openOrder(token, guest)).toEqual({ shown: false, viewer: null, wayIn: "number" });
  });

  it("shows the store's reason and time once an order is declined", async () => {
    const s = await store();
    const { token, orderId } = await place(s);
    await admin().execute(sql`update orders set status = 'declined',
        decline_reason = 'Out of stock this week' where id = ${orderId}`);
    const order = await openOrder(token!, { ...guest, userId: s.userId });
    expect(order).toMatchObject({ status: "declined", reason: "Out of stock this week" });
    expect(await openOrder(token!, guest)).toMatchObject({
      status: "declined",
      reason: null,
      decidedAt: expect.any(Date),
    });
  });

  it("returns null for a malformed or unknown token", async () => {
    const s = await store();
    const token = (await place(s)).token!;
    const other = `${token.slice(0, 42)}${token.endsWith("A") ? "B" : "A"}`;
    for (const wrong of [other, token.slice(1), `${token}A`, "", "../x"]) {
      expect(await openOrder(wrong, guest)).toBeNull();
    }
  });
});

describe("listPurchases", () => {
  it("lists a business's orders for its members, and nothing for anyone else", async () => {
    const s = await store();
    const buyer = await createBusiness({ name: "Galle Electric" });
    const staffId = await addMember(buyer.businessId, "staff");
    await place(s, buyer);
    await place(s, buyer);
    await place(s); // a guest order at the same store

    const mine = await listPurchases(buyer.userId, buyer.businessId, 1);
    expect(mine.total).toBe(2);
    expect(mine.purchases.map((p) => p.number)).toEqual(["LL-00002", "LL-00001"]);
    expect(mine.purchases[0]).toMatchObject({ storeName: "Lanka Lighting", total: 200000 });
    expect((await listPurchases(staffId, buyer.businessId, 1)).total).toBe(2);

    // The seller, a stranger and another business's member see nothing.
    const stranger = await createUser();
    const other = await createBusiness({ name: "Matara Traders" });
    for (const userId of [s.userId, stranger.id, other.userId]) {
      expect(await listPurchases(userId, buyer.businessId, 1)).toEqual({ purchases: [], total: 0 });
    }
    // Pages past the end are empty.
    expect((await listPurchases(buyer.userId, buyer.businessId, 2)).purchases).toEqual([]);
  });
});

describe("listOwnPurchases", () => {
  const none = { purchases: [], total: 0 };

  it("lists the orders a person placed for themselves, for that person only", async () => {
    const s = await store();
    const person = await createUser();
    const other = await createUser();
    await place(s, { userId: person.id });
    await place(s, { userId: person.id });
    await place(s, { userId: other.id });
    await place(s); // a guest, with the same name and number

    const mine = await listOwnPurchases(person.id, 1);
    expect(mine.total).toBe(2);
    expect(mine.purchases.map((p) => p.number)).toEqual(["LL-00002", "LL-00001"]);
    expect(mine.purchases[0]).toMatchObject({ storeName: "Lanka Lighting", total: 200000 });
    expect((await listOwnPurchases(other.id, 1)).purchases.map((p) => p.number)).toEqual([
      "LL-00003",
    ]);
    // Not the seller, whose Orders page has them, nor a page past the end.
    expect(await listOwnPurchases(s.userId, 1)).toEqual(none);
    expect((await listOwnPurchases(person.id, 2)).purchases).toEqual([]);
    expect(await listOwnPurchases(person.id, 1_000_000)).toEqual(none);
  });

  it("keeps a person's orders and their business's orders apart", async () => {
    const s = await store();
    const person = await createUser();
    await place(s, { userId: person.id });
    // They join a business later, and order for it.
    const business = await createBusiness({ name: "Galle Electric" });
    await admin().execute(sql`insert into memberships (business_id, user_id, role)
      values (${business.businessId}, ${person.id}, 'owner')`);
    const theirs = async () =>
      (await listOwnPurchases(person.id, 1)).purchases.map((p) => p.number);
    const forBusiness = async () =>
      (await listPurchases(person.id, business.businessId, 1)).purchases.map((p) => p.number);
    expect(await theirs()).toEqual(["LL-00001"]);
    expect(await forBusiness()).toEqual([]);
    await place(s, { userId: person.id, businessId: business.businessId });
    expect(await theirs()).toEqual(["LL-00001"]);
    expect(await forBusiness()).toEqual(["LL-00002"]);
    // A colleague never sees the personal order.
    expect(await listOwnPurchases(business.userId, 1)).toEqual(none);
    expect((await listPurchases(business.userId, business.businessId, 1)).total).toBe(1);
    // An order whose business is gone does not become personal.
    await admin().execute(sql`update orders set buyer_business_id = null
      where buyer_business_id = ${business.businessId}`);
    expect(await theirs()).toEqual(["LL-00001"]);
  });
  it("drops an order when the store deletes that customer's details", async () => {
    const s = await store();
    const person = await createUser();
    const { token } = await place(s, { userId: person.id });
    await withBusiness(s.businessId, s.userId, ({ tx }) =>
      tx.execute(sql`select app.delete_guest_order_details('94771234567')`),
    );
    expect(await listOwnPurchases(person.id, 1)).toEqual(none);
    expect(await openOrder(token!, guest)).not.toBeNull();
  });
});
