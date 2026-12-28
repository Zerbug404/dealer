import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { priceLists } from "@/modules/pricing/schema";
import { admin, createBusiness } from "@/test/tenancy";
import { loadStoreBuyer, type StoreBuyer } from "./buyer";
import { loadStoreHome, loadStoreProducts, loadTradeVariantPrices } from "./queries";
import { parseStoreProductQuery } from "./rules";

// Store pages give an approved buyer their list's prices and everyone else Retail
// (docs/specs/M3-pricing.md, ticket 10).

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

describe("loadStoreBuyer", () => {
  it("is the approved business the person buys as, and null for everyone else", async () => {
    const s = await store();
    expect(await loadStoreBuyer(s.slug, s.businessId)).toBeNull();

    const b = await buyerAt(s);
    session.userId = b.userId;
    expect(await loadStoreBuyer(s.slug, s.businessId)).toEqual({
      userId: b.userId,
      buyerId: b.businessId,
      label: "Reseller price",
      showRetailStrike: true,
    });

    // The cookie naming someone else's business is ignored.
    const other = await buyerAt(s);
    session.buyingAs = other.businessId;
    expect((await loadStoreBuyer(s.slug, s.businessId))?.buyerId).toBe(b.businessId);

    const revoked = await buyerAt(s, "revoked");
    session.userId = revoked.userId;
    session.buyingAs = undefined;
    expect(await loadStoreBuyer(s.slug, s.businessId)).toBeNull();

    // The seller's own owner sees Retail on their store, even when they also
    // belong to an approved buyer.
    session.userId = s.userId;
    expect(await loadStoreBuyer(s.slug, s.businessId)).toBeNull();
    await admin().execute(sql`insert into memberships (business_id, user_id, role)
      values (${b.businessId}, ${s.userId}, 'staff')`);
    session.buyingAs = b.businessId;
    expect(await loadStoreBuyer(s.slug, s.businessId)).toBeNull();
  });

  it("is null at a store that has not approved the business", async () => {
    const approvedAt = await store();
    const elsewhere = await store();
    const b = await buyerAt(approvedAt);
    session.userId = b.userId;
    expect((await loadStoreBuyer(approvedAt.slug, approvedAt.businessId))?.buyerId).toBe(
      b.businessId,
    );
    expect(await loadStoreBuyer(elsewhere.slug, elsewhere.businessId)).toBeNull();
    // Even passing the approved buyer explicitly gives nothing at the other store.
    const buyer: StoreBuyer = {
      userId: b.userId,
      buyerId: b.businessId,
      label: "Reseller price",
      showRetailStrike: true,
    };
    expect(
      await loadTradeVariantPrices(elsewhere.slug, buyer, [elsewhere.desk.variantId]),
    ).toBeNull();
  });
});

describe("store pages with trade prices", () => {
  it("give an approved buyer their prices, sorted on them, and guests Retail only", async () => {
    const s = await store();
    const b = await buyerAt(s);
    const buyer: StoreBuyer = {
      userId: b.userId,
      buyerId: b.businessId,
      label: "Reseller price",
      showRetailStrike: true,
    };
    const query = parseStoreProductQuery({ sort: "price_asc" });

    const guest = await loadStoreProducts(s.slug, query);
    expect(guest!.rows.map((row) => [row.name, row.minPrice, row.trade])).toEqual([
      ["Lamp", 10_000, null],
      ["Desk", 20_000, null],
    ]);

    const trade = await loadStoreProducts(s.slug, query, buyer);
    expect(trade!.total).toBe(2);
    expect(trade!.rows.map((row) => [row.name, row.trade])).toEqual([
      ["Desk", { low: 5_000, high: 5_000, label: "Reseller price", strikeRetail: true }],
      // No entered price and no percentage: Retail, so nothing to cross out.
      ["Lamp", { low: 10_000, high: 10_000, label: "Reseller price", strikeRetail: false }],
    ]);

    // A page past what the database serves is empty, not an error.
    const far = await loadStoreProducts(s.slug, parseStoreProductQuery({ page: "10000" }), buyer);
    expect(far).toMatchObject({ rows: [], total: 2 });

    const home = await loadStoreHome(s.slug, ["featured", "new_arrivals"], buyer);
    expect(home!.featured.map((row) => row.name)).toEqual(["Lamp"]);
    expect(home!.newArrivals.map((row) => row.trade?.label)).toEqual([
      "Reseller price",
      "Reseller price",
    ]);
    const guestHome = await loadStoreHome(s.slug, ["new_arrivals"]);
    expect(guestHome!.newArrivals.every((row) => row.trade === null)).toBe(true);

    expect(await loadTradeVariantPrices(s.slug, buyer, [s.desk.variantId])).toEqual({
      label: "Reseller price",
      prices: { [s.desk.variantId]: { price: 5_000, strikeRetail: true } },
    });
    expect(await loadTradeVariantPrices(s.slug, null, [s.desk.variantId])).toBeNull();
  });

  it("search finds the same products for everyone, with the buyer's own prices", async () => {
    const s = await store();
    await product(s.businessId, "Tall desk lamp", 8_000);
    const b = await buyerAt(s);
    const buyer: StoreBuyer = {
      userId: b.userId,
      buyerId: b.businessId,
      label: "Reseller price",
      showRetailStrike: true,
    };
    const find = async (params: Record<string, string>, as: StoreBuyer | null) => {
      const page = await loadStoreProducts(s.slug, parseStoreProductQuery(params), as);
      return { total: page!.total, rows: page!.rows.map((row) => [row.name, row.trade?.low]) };
    };

    expect(await find({ q: "lamp tall" }, buyer)).toEqual({
      total: 1,
      rows: [["Tall desk lamp", 8_000]],
    });
    expect(await find({ q: "lamp tall" }, null)).toEqual({
      total: 1,
      rows: [["Tall desk lamp", undefined]],
    });
    // Desk is Rs 200 for guests and Rs 50 for this buyer, so the order differs.
    expect((await find({ q: "desk", sort: "price_asc" }, buyer)).rows).toEqual([
      ["Desk", 5_000],
      ["Tall desk lamp", 8_000],
    ]);
    expect((await find({ q: "desk", sort: "price_desc" }, buyer)).rows).toEqual([
      ["Tall desk lamp", 8_000],
      ["Desk", 5_000],
    ]);
    expect((await find({ q: "desk", sort: "price_asc" }, null)).rows).toEqual([
      ["Tall desk lamp", undefined],
      ["Desk", undefined],
    ]);
    expect(await find({ q: "desk", max: "60" }, buyer)).toEqual({
      total: 1,
      rows: [["Desk", 5_000]],
    });
    expect((await find({ q: "desk", max: "60" }, null)).rows).toEqual([]);
    expect(await find({ q: "desk", sort: "price_asc", page: "2" }, buyer)).toEqual({
      total: 2,
      rows: [],
    });
  });

  it("gives nothing to a buyer object that is not entitled", async () => {
    const s = await store();
    const stranger = await createBusiness({ name: "Stranger" });
    const approved = await buyerAt(s);
    // A forged buyer: a real approved business id, but the person is not its member.
    const forged: StoreBuyer = {
      userId: stranger.userId,
      buyerId: approved.businessId,
      label: "Reseller price",
      showRetailStrike: true,
    };
    expect(await loadTradeVariantPrices(s.slug, forged, [s.desk.variantId])).toBeNull();
    const page = await loadStoreProducts(s.slug, parseStoreProductQuery({}), forged);
    expect(page!.rows).toEqual([]);
    for (const params of [{ q: "desk" }, { q: "desk", sort: "price_asc" }]) {
      const found = await loadStoreProducts(s.slug, parseStoreProductQuery(params), forged);
      expect(found).toMatchObject({ rows: [], total: 0 });
    }
  });
});
