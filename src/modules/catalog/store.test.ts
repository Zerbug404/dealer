import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withStore } from "@/lib/tenancy";
import { admin, createBusiness } from "@/test/tenancy";
import { categories, products, productVariants } from "./schema";
import {
  countStoreProducts,
  listStoreBrands,
  listStoreCategories,
  listStoreProducts,
  type StoreProductFilter,
} from "./store";

const all: StoreProductFilter = {
  search: "",
  categorySlug: null,
  brand: null,
  minPrice: null,
  maxPrice: null,
  inStock: false,
  sort: "newest",
  limit: 24,
  offset: 0,
};

type Seed = {
  name: string;
  brand?: string;
  category?: string;
  hidden?: boolean;
  featured?: boolean;
  variants: { sku: string; price: number; stock?: number | null }[];
};

async function seed(businessId: string, items: Seed[]) {
  const names = [...new Set(items.flatMap((item) => (item.category ? [item.category] : [])))];
  const made = names.length
    ? await admin()
        .insert(categories)
        .values(
          names.map((name, position) => ({
            businessId,
            name,
            slug: name.toLowerCase().replace(/ /g, "-"),
            position,
          })),
        )
        .returning({ id: categories.id, name: categories.name })
    : [];
  for (const [index, item] of items.entries()) {
    const [product] = await admin()
      .insert(products)
      .values({
        businessId,
        name: item.name,
        brand: item.brand ?? "",
        status: item.hidden ? "hidden" : "active",
        featured: item.featured ?? false,
        categoryId: made.find((row) => row.name === item.category)?.id ?? null,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)),
      })
      .returning({ id: products.id });
    if (item.variants.length) {
      await admin()
        .insert(productVariants)
        .values(
          item.variants.map((variant, position) => ({
            businessId,
            productId: product!.id,
            sku: variant.sku,
            retailPrice: variant.price,
            stockQty: variant.stock ?? null,
            position,
          })),
        );
    }
  }
}

async function names(slug: string, filter: Partial<StoreProductFilter> = {}) {
  return withStore(slug, async (context) => {
    const page = await listStoreProducts(context, { ...all, ...filter });
    return { names: page.rows.map((row) => row.name), total: page.total };
  });
}

describe("store catalog reads", () => {
  it("lists only the store's own active products with variants", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await seed(a.businessId, [
      { name: "Cable", category: "Cables", variants: [{ sku: "A1", price: 50_000 }] },
      {
        name: "Hidden",
        brand: "Ghost",
        category: "Secret",
        hidden: true,
        variants: [{ sku: "A2", price: 1 }],
      },
      { name: "Bare", brand: "Empty brand", category: "Bare shelf", variants: [] },
      { name: "No variants", variants: [] },
    ]);
    await seed(b.businessId, [
      {
        name: "Other store",
        brand: "Rival",
        category: "Others",
        variants: [{ sku: "B1", price: 1 }],
      },
    ]);
    expect(await names(a.slug)).toEqual({ names: ["Cable"], total: 1 });
    await withStore(a.slug, async (context) => {
      expect(await listStoreCategories(context)).toEqual([{ name: "Cables", slug: "cables" }]);
      expect(await listStoreBrands(context)).toEqual([]);
      expect(await countStoreProducts(context)).toBe(1);
    });
    // Another store's category slug or brand matches nothing here.
    for (const filter of [
      { categorySlug: "others" },
      { brand: "Rival" },
      { search: "B1" },
      { search: "A2" },
      { brand: "Ghost" },
      { categorySlug: "secret" },
    ]) {
      expect(await names(a.slug, filter)).toEqual({ names: [], total: 0 });
    }
  });

  it("searches, filters and sorts", async () => {
    const a = await createBusiness();
    await seed(a.businessId, [
      {
        name: "USB-C cable",
        brand: "Anker",
        category: "Cables",
        variants: [{ sku: "CBL-1", price: 99_000, stock: 0 }],
      },
      {
        name: "Wall charger",
        brand: "anker",
        category: "Chargers",
        featured: true,
        variants: [
          { sku: "CHR-1", price: 250_000, stock: 4 },
          { sku: "CHR-2", price: 300_000, stock: 0 },
        ],
      },
      {
        name: "Earbuds",
        brand: "Baseus",
        variants: [{ sku: "AUD-100%", price: 500_000 }],
      },
    ]);
    expect((await names(a.slug)).names).toEqual(["Earbuds", "Wall charger", "USB-C cable"]);
    expect((await names(a.slug, { sort: "featured" })).names[0]).toBe("Wall charger");
    expect((await names(a.slug, { sort: "price_asc" })).names).toEqual([
      "USB-C cable",
      "Wall charger",
      "Earbuds",
    ]);
    expect((await names(a.slug, { search: "chr-2" })).names).toEqual(["Wall charger"]);
    expect((await names(a.slug, { search: "100%" })).names).toEqual(["Earbuds"]);
    expect((await names(a.slug, { search: "%" })).names).toEqual(["Earbuds"]);
    expect((await names(a.slug, { brand: "ANKER" })).total).toBe(2);
    expect((await names(a.slug, { categorySlug: "chargers" })).names).toEqual(["Wall charger"]);
    expect((await names(a.slug, { inStock: true })).names).toEqual(["Earbuds", "Wall charger"]);
    expect((await names(a.slug, { minPrice: 100_000, maxPrice: 400_000 })).names).toEqual([
      "Wall charger",
    ]);
    const page = await names(a.slug, { limit: 1, offset: 5 });
    expect(page).toEqual({ names: [], total: 0 });
    await withStore(a.slug, async (context) => {
      const [charger] = (await listStoreProducts(context, { ...all, search: "wall" })).rows;
      expect(charger).toMatchObject({ minPrice: 250_000, maxPrice: 300_000, outOfStock: false });
      const [cable] = (await listStoreProducts(context, { ...all, search: "usb" })).rows;
      expect(cable?.outOfStock).toBe(true);
      expect(await listStoreBrands(context)).toEqual(["Anker", "Baseus"]);
    });
  });

  it("treats untracked stock as available", async () => {
    const a = await createBusiness();
    await seed(a.businessId, [
      {
        name: "Desk fan",
        variants: [
          { sku: "FAN-1", price: 700_000, stock: 0 },
          { sku: "FAN-2", price: 700_000, stock: null },
        ],
      },
      { name: "Sold out", variants: [{ sku: "OUT-1", price: 1_000, stock: 0 }] },
    ]);
    await withStore(a.slug, async (context) => {
      const rows = (await listStoreProducts(context, all)).rows;
      expect(rows.map((row) => [row.name, row.outOfStock])).toEqual([
        ["Sold out", true],
        ["Desk fan", false],
      ]);
    });
    expect((await names(a.slug, { inStock: true })).names).toEqual(["Desk fan"]);
  });

  it("never returns trade or private columns", async () => {
    const a = await createBusiness();
    await seed(a.businessId, [{ name: "Cable", variants: [{ sku: "A1", price: 1_000 }] }]);
    await admin().execute(
      sql`update products set description = 'internal' where business_id = ${a.businessId}`,
    );
    const row = await withStore(
      a.slug,
      async (context) => (await listStoreProducts(context, all)).rows[0],
    );
    expect(Object.keys(row!).sort()).toEqual(
      ["brand", "coverPath", "id", "maxPrice", "minPrice", "name", "outOfStock", "tag"].sort(),
    );
  });
});
