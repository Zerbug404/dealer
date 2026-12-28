import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { priceLists } from "@/modules/pricing/schema";
import { admin, createBusiness, createUser } from "@/test/tenancy";
import { loadStoreCart } from "./cart";
import { loadCartAction } from "./cart-actions";

// The cart is priced on the server for whoever is looking (docs/specs/M4-orders.md,
// ticket 4): Retail for guests, the approved list for an approved buyer.

const session = vi.hoisted(() => ({
  userId: null as string | null,
  buyingAs: undefined as string | undefined,
}));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () =>
    session.userId ? { id: session.userId, email: "person@example.test" } : null,
  // Previews of stores that are not open read the whole session.
  getAdminSession: async () =>
    session.userId ? { id: session.userId, email: "", sessionId: "", twoStep: false } : null,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "dealer-buying-as" && session.buyingAs ? { value: session.buyingAs } : undefined,
  }),
}));
// React's cache() keeps results per request; tests call the loader as separate requests.
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  cache: <T extends (...args: never[]) => unknown>(fn: T) => fn,
}));

async function product(businessId: string, name: string, retail: number, featured = false) {
  const productId = randomUUID();
  const variantId = randomUUID();
  await admin().execute(sql`insert into products (id, business_id, name, featured)
    values (${productId}, ${businessId}, ${name}, ${featured})`);
  await admin()
    .execute(sql`insert into product_variants (id, business_id, product_id, sku, retail_price)
    values (${variantId}, ${businessId}, ${productId}, ${`${name}-${variantId.slice(0, 6)}`}, ${retail})`);
  return { productId, variantId };
}

/** A store with Retail and Reseller (entered prices, Retail crossed out). */
async function store() {
  const seller = await createBusiness({ name: "Seller" });
  const lists = await admin()
    .insert(priceLists)
    .values([
      { businessId: seller.businessId, name: "Retail", label: "Retail", isRetail: true },
      {
        businessId: seller.businessId,
        name: "Reseller",
        label: "Reseller price",
        showRetailStrike: true,
      },
    ])
    .returning();
  const lamp = await product(seller.businessId, "Lamp", 10_000, true);
  const desk = await product(seller.businessId, "Desk", 20_000);
  await admin().execute(sql`insert into prices (business_id, price_list_id, variant_id, price)
    values (${seller.businessId}, ${lists[1]!.id}, ${desk.variantId}, 5_000)`);
  return { ...seller, resellerId: lists[1]!.id, lamp, desk };
}

type Store = Awaited<ReturnType<typeof store>>;

async function buyerAt(s: Store, status: "approved" | "revoked" = "approved") {
  const business = await createBusiness({ name: "Buyer" });
  await admin().execute(sql`insert into trade_access
      (business_id, buyer_business_id, status, price_list_id, decided_at)
    values (${s.businessId}, ${business.businessId}, ${status},
      ${status === "approved" ? s.resellerId : null}, now())`);
  return business;
}

beforeEach(() => {
  session.userId = null;
  session.buyingAs = undefined;
});

const line = (variantId: string, quantity = 1) => ({ variantId, quantity });

describe("loadStoreCart", () => {
  it("prices a guest's cart at Retail with the store's delivery options", async () => {
    const s = await store();
    await admin().execute(sql`update businesses set settings = jsonb_set(settings, '{checkout}',
        '{"pickup": true, "delivery": true, "deliveryFee": 40000, "freeDeliveryOver": 1000000}')
      where id = ${s.businessId}`);
    const cart = await loadStoreCart(s.slug, [line(s.lamp.variantId, 2), line(s.desk.variantId)]);
    expect(cart?.label).toBeNull();
    expect(cart?.lines.map((l) => [l.productName, l.unitPrice, l.quantity, l.lineTotal])).toEqual([
      ["Lamp", 10_000, 2, 20_000],
      ["Desk", 20_000, 1, 20_000],
    ]);
    expect(cart?.lines.every((l) => !l.strikeRetail)).toBe(true);
    expect(cart?.subtotal).toBe(40_000);
    expect(cart?.checkout).toEqual({
      pickup: true,
      delivery: true,
      deliveryFee: 40_000,
      freeDeliveryOver: 1_000_000,
      messageTemplate: null,
    });
  });

  it("prices for the chosen business only, and says whose prices they are", async () => {
    const s = await store();
    const approved = await buyerAt(s);
    const plain = await createBusiness({ name: "Plain" });
    await admin().execute(sql`insert into memberships (business_id, user_id, role)
      values (${approved.businessId}, ${plain.userId}, 'staff')`);
    const read = async () => {
      const cart = await loadStoreCart(s.slug, [line(s.desk.variantId)]);
      return [cart?.pricedFor, cart?.label, cart?.lines[0]?.unitPrice];
    };
    expect(await read()).toEqual([null, null, 20_000]);
    session.userId = plain.userId;
    // Not chosen yet: Retail, and nothing about the approved business.
    const cart = await loadStoreCart(s.slug, [line(s.desk.variantId)]);
    expect(await read()).toEqual([null, null, 20_000]);
    expect(JSON.stringify(cart)).not.toContain("Reseller price");
    session.buyingAs = approved.businessId;
    expect(await read()).toEqual([approved.businessId, "Reseller price", 5_000]);
    session.buyingAs = plain.businessId;
    expect(await read()).toEqual([plain.businessId, null, 20_000]);
    // Someone else's cookie value is ignored.
    session.userId = (await createUser()).id;
    session.buyingAs = approved.businessId;
    expect(await read()).toEqual([null, null, 20_000]);
  });

  it("gives an approved buyer their list's prices, and a revoked one Retail", async () => {
    const s = await store();
    const buyer = await buyerAt(s);
    session.userId = buyer.userId;
    const cart = await loadStoreCart(s.slug, [line(s.desk.variantId)]);
    expect(cart?.label).toBe("Reseller price");
    expect(cart?.lines[0]).toMatchObject({
      unitPrice: 5_000,
      retailPrice: 20_000,
      strikeRetail: true,
    });

    const revoked = await buyerAt(s, "revoked");
    session.userId = revoked.userId;
    const retail = await loadStoreCart(s.slug, [line(s.desk.variantId)]);
    expect(retail?.label).toBeNull();
    expect(retail?.lines[0]).toMatchObject({ unitPrice: 20_000, strikeRetail: false });
  });

  it("never prices another store's variants for an approved buyer, nor trade where not approved", async () => {
    const a = await store();
    const b = await store();
    const buyer = await buyerAt(b);
    session.userId = buyer.userId;
    // Approved at B only: Retail at A, and B's variants are not A's to sell.
    const atA = await loadStoreCart(a.slug, [line(a.desk.variantId), line(b.desk.variantId)]);
    expect(atA?.label).toBeNull();
    expect(atA?.lines.map((l) => [l.variantId, l.unitPrice])).toEqual([[a.desk.variantId, 20_000]]);
    expect(atA?.unavailable).toEqual([b.desk.variantId]);
    expect(JSON.stringify(atA)).not.toContain("Reseller");
  });

  it("carries no trade data for guests, revoked buyers and members", async () => {
    const s = await store();
    const revoked = await buyerAt(s, "revoked");
    for (const userId of [null, revoked.userId, s.userId]) {
      session.userId = userId;
      const cart = await loadStoreCart(s.slug, [line(s.desk.variantId), line(s.lamp.variantId)]);
      const text = JSON.stringify(cart);
      // The Reseller price of the desk is 5,000 cents, unlike any Retail price here.
      expect(text).not.toContain("5000");
      expect(text).not.toContain("Reseller");
    }
  });

  it("gives members of the store Retail", async () => {
    const s = await store();
    session.userId = s.userId;
    const cart = await loadStoreCart(s.slug, [line(s.desk.variantId)]);
    expect(cart?.lines[0]?.unitPrice).toBe(20_000);
  });

  it("drops other stores' variants, hidden products and out-of-stock variants", async () => {
    const s = await store();
    const other = await store();
    const hidden = await product(s.businessId, "Hidden", 1_000);
    await admin().execute(
      sql`update products set status = 'hidden' where id = ${hidden.productId}`,
    );
    const sold = await product(s.businessId, "Sold out", 1_000);
    await admin().execute(
      sql`update product_variants set stock_qty = 0 where id = ${sold.variantId}`,
    );
    const missing = randomUUID();
    const cart = await loadStoreCart(s.slug, [
      line(s.lamp.variantId),
      line(other.lamp.variantId),
      line(hidden.variantId),
      line(sold.variantId),
      line(missing),
    ]);
    expect(cart?.lines.map((l) => l.variantId)).toEqual([s.lamp.variantId]);
    expect(cart?.unavailable).toEqual([
      other.lamp.variantId,
      hidden.variantId,
      sold.variantId,
      missing,
    ]);
    expect(JSON.stringify(cart)).not.toContain('Seller",');
  });

  it("fits quantities to the minimum order and pack size", async () => {
    const s = await store();
    await admin().execute(sql`update products set min_order_qty = 10, pack_size = 5
      where id = ${s.lamp.productId}`);
    const cart = await loadStoreCart(s.slug, [line(s.lamp.variantId, 3)]);
    expect(cart?.lines[0]).toMatchObject({ quantity: 10, adjusted: true, lineTotal: 100_000 });
    // With packs of 12 the smallest order is 12, not 10.
    await admin().execute(sql`update products set pack_size = 12 where id = ${s.lamp.productId}`);
    const packs = await loadStoreCart(s.slug, [line(s.lamp.variantId, 10)]);
    expect(packs?.lines[0]).toMatchObject({ quantity: 12, adjusted: true, unit: "piece" });
    await admin().execute(sql`update products set pack_size = 5 where id = ${s.lamp.productId}`);
    const exact = await loadStoreCart(s.slug, [line(s.lamp.variantId, 15)]);
    expect(exact?.lines[0]).toMatchObject({ quantity: 15, adjusted: false });
  });

  it("returns nothing for a store that is not open", async () => {
    const s = await store();
    await admin().execute(
      sql`update businesses set status = 'suspended' where id = ${s.businessId}`,
    );
    expect(await loadStoreCart(s.slug, [line(s.lamp.variantId)])).toBeNull();
    expect(await loadStoreCart("no-such-store", [])).toBeNull();
  });
});

describe("loadCartAction", () => {
  it("refuses malformed carts before reading anything", async () => {
    const s = await store();
    expect(await loadCartAction("Bad Slug", [])).toEqual({ ok: false });
    expect(await loadCartAction(s.slug, [{ variantId: "x", quantity: 1 }])).toEqual({ ok: false });
    expect(await loadCartAction(s.slug, [line(s.lamp.variantId, 0)])).toEqual({ ok: false });
    expect(
      await loadCartAction(s.slug, [line(s.lamp.variantId), line(s.lamp.variantId.toUpperCase())]),
    ).toEqual({ ok: false });
    const many = Array.from({ length: 101 }, () => line(randomUUID()));
    expect(await loadCartAction(s.slug, many)).toEqual({ ok: false });
    const ok = await loadCartAction(s.slug, [line(s.lamp.variantId)]);
    expect(ok.ok && ok.cart.lines[0]?.unitPrice).toBe(10_000);
  });
});
