import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { admin, createBusiness } from "@/test/tenancy";
import {
  countFeaturedProducts,
  listCategoryOptions,
  listProducts,
  linkedProducts,
  productNames,
  productTotals,
} from "./queries";
import { parseProductListQuery } from "./rules";
import { categories, products, productVariants } from "./schema";

type VariantSeed = { sku: string; price?: number; stock?: number | null; low?: number | null };

async function seedProduct(
  businessId: string,
  {
    name,
    brand = "",
    status = "active" as const,
    categoryId = null as string | null,
    variants,
  }: {
    name: string;
    brand?: string;
    status?: "active" | "hidden";
    categoryId?: string | null;
    variants: VariantSeed[];
  },
) {
  const [product] = await admin()
    .insert(products)
    .values({ businessId, name, brand, status, categoryId })
    .returning();
  await admin()
    .insert(productVariants)
    .values(
      variants.map((variant, position) => ({
        businessId,
        productId: product!.id,
        sku: variant.sku,
        retailPrice: variant.price ?? 100_00,
        stockQty: variant.stock ?? null,
        lowStockLevel: variant.low ?? null,
        position,
      })),
    );
  return product!;
}

async function seedCatalog() {
  const business = await createBusiness({ name: "Seller" });
  const [cables] = await admin()
    .insert(categories)
    .values({ businessId: business.businessId, name: "Cables", slug: "cables", position: 1 })
    .returning();
  const [audio] = await admin()
    .insert(categories)
    .values({ businessId: business.businessId, name: "Audio", slug: "audio", position: 0 })
    .returning();
  const id = business.businessId;
  await seedProduct(id, {
    name: "USB-C cable",
    brand: "Anker",
    categoryId: cables!.id,
    variants: [{ sku: "CAB-1", price: 1_190_00, stock: 120, low: 10 }],
  });
  await seedProduct(id, {
    name: "Headphones",
    categoryId: audio!.id,
    variants: [
      { sku: "AUD-BLK", price: 12_990_00, stock: 5, low: 10 },
      { sku: "AUD-WHT", price: 13_490_00, stock: 40, low: 10 },
    ],
  });
  await seedProduct(id, {
    name: "Speaker",
    status: "hidden",
    categoryId: audio!.id,
    variants: [{ sku: "SPK-1", stock: 0 }],
  });
  await seedProduct(id, { name: "100% cotton bag", variants: [{ sku: "BAG_1" }] });
  return { ...business, cables: cables!, audio: audio! };
}

const query = (params: Record<string, string> = {}) => parseProductListQuery(params);

describe("listProducts", () => {
  it("lists products newest first with their variants summarised", async () => {
    const seller = await seedCatalog();
    const { rows, total } = await listProducts(seller.businessId, seller.userId, query());
    expect(total).toBe(4);
    expect(rows.map((row) => row.name)).toEqual([
      "100% cotton bag",
      "Speaker",
      "Headphones",
      "USB-C cable",
    ]);
    expect(rows[2]).toMatchObject({
      categoryName: "Audio",
      variantCount: 2,
      firstSku: "AUD-BLK",
      minPrice: 12_990_00,
      maxPrice: 13_490_00,
      stockTotal: 45,
      stockState: "low",
    });
    expect(rows[0]).toMatchObject({
      stockTotal: null,
      stockState: "untracked",
      categoryName: null,
    });
    expect(rows[1]).toMatchObject({ stockTotal: 0, stockState: "out", status: "hidden" });
  });

  it("searches names, brands, SKUs and barcodes, matching % and _ literally", async () => {
    const seller = await seedCatalog();
    const names = async (q: string) =>
      (await listProducts(seller.businessId, seller.userId, query({ q }))).rows.map((r) => r.name);
    expect(await names("anker")).toEqual(["USB-C cable"]);
    expect(await names("aud-wht")).toEqual(["Headphones"]);
    expect(await names("100%")).toEqual(["100% cotton bag"]);
    expect(await names("G_1")).toEqual(["100% cotton bag"]);
    expect(await names("%")).toEqual(["100% cotton bag"]);
  });

  it("filters by category, no category, status and stock", async () => {
    const seller = await seedCatalog();
    const names = async (params: Record<string, string>) =>
      (await listProducts(seller.businessId, seller.userId, query(params))).rows.map((r) => r.name);
    expect(await names({ category: seller.audio.id })).toEqual(["Speaker", "Headphones"]);
    expect(await names({ category: "none" })).toEqual(["100% cotton bag"]);
    expect(await names({ status: "hidden" })).toEqual(["Speaker"]);
    expect(await names({ stock: "low" })).toEqual(["Headphones"]);
    expect(await names({ stock: "out" })).toEqual(["Speaker"]);
    expect(await names({ stock: "in_stock" })).toEqual(["USB-C cable"]);
    expect(await names({ stock: "untracked" })).toEqual(["100% cotton bag"]);
    expect(await names({ category: seller.audio.id, status: "active" })).toEqual(["Headphones"]);
  });

  it("pages through results and reports the total past the last page", async () => {
    const seller = await createBusiness();
    for (let i = 0; i < 30; i += 1) {
      await seedProduct(seller.businessId, { name: `Item ${i}`, variants: [{ sku: `ITEM-${i}` }] });
    }
    const first = await listProducts(seller.businessId, seller.userId, query());
    expect(first.rows).toHaveLength(25);
    expect(first.total).toBe(30);
    const second = await listProducts(seller.businessId, seller.userId, query({ page: "2" }));
    expect(second.rows).toHaveLength(5);
    const past = await listProducts(seller.businessId, seller.userId, query({ page: "9" }));
    expect(past).toEqual({ rows: [], total: 30 });
  });

  it("never shows another business's products, even with its category id", async () => {
    const a = await seedCatalog();
    const b = await seedCatalog();
    const mine = await listProducts(a.businessId, a.userId, query());
    expect(mine.total).toBe(4);
    const viaOther = await listProducts(a.businessId, a.userId, query({ category: b.audio.id }));
    expect(viaOther).toEqual({ rows: [], total: 0 });
    await expect(listProducts(a.businessId, b.userId, query())).rejects.toThrow();
  });
});

describe("productTotals", () => {
  it("counts products, status and stock problems for one business", async () => {
    const a = await seedCatalog();
    await seedCatalog();
    expect(await productTotals(a.businessId, a.userId)).toEqual({
      products: 4,
      active: 3,
      hidden: 1,
      low: 1,
      out: 1,
    });
  });

  it("is all zeros for a new business", async () => {
    const business = await createBusiness();
    expect(await productTotals(business.businessId, business.userId)).toEqual({
      products: 0,
      active: 0,
      hidden: 0,
      low: 0,
      out: 0,
    });
  });
});

describe("countFeaturedProducts", () => {
  it("counts only this business's featured products that buyers can see", async () => {
    const a = await createBusiness();
    const b = await createBusiness();
    await admin()
      .insert(products)
      .values([
        { businessId: a.businessId, name: "Shown", featured: true },
        { businessId: a.businessId, name: "Hidden", featured: true, status: "hidden" },
        { businessId: a.businessId, name: "Plain" },
        { businessId: b.businessId, name: "Theirs", featured: true },
        { businessId: b.businessId, name: "Theirs too", featured: true },
      ]);
    expect(await countFeaturedProducts(a.businessId, a.userId)).toBe(1);
    await expect(countFeaturedProducts(b.businessId, a.userId)).rejects.toThrow();
  });
});

describe("listCategoryOptions", () => {
  it("lists only this business's categories in display order", async () => {
    const a = await seedCatalog();
    await seedCatalog();
    const options = await listCategoryOptions(a.businessId, a.userId);
    expect(options.map((option) => option.name)).toEqual(["Audio", "Cables"]);
  });
});

describe("productNames", () => {
  it("names the business's own products only", async () => {
    const a = await createBusiness({ name: "Names" });
    const b = await createBusiness({ name: "Other names" });
    const lamp = await seedProduct(a.businessId, { name: "Desk lamp", variants: [{ sku: "L-1" }] });
    const theirs = await seedProduct(b.businessId, {
      name: "Their fan",
      variants: [{ sku: "F-1" }],
    });
    const names = await productNames(a.businessId, a.userId, [lamp.id, theirs.id, lamp.id]);
    expect(Object.fromEntries(names)).toEqual({ [lamp.id]: "Desk lamp" });
    expect((await productNames(a.businessId, a.userId, [])).size).toBe(0);
    await expect(productNames(b.businessId, a.userId, [theirs.id])).rejects.toThrow();
    // Links also need to know what buyers can't open.
    await admin().update(products).set({ status: "hidden" }).where(eq(products.id, lamp.id));
    const linked = await linkedProducts(a.businessId, a.userId, [lamp.id, theirs.id]);
    expect(Object.fromEntries(linked)).toEqual({ [lamp.id]: { name: "Desk lamp", hidden: true } });
    await expect(linkedProducts(b.businessId, a.userId, [theirs.id])).rejects.toThrow();
  });
});
