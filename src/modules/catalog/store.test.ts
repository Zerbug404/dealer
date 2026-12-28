import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { withStore } from "@/lib/tenancy";
import { admin, createBusiness } from "@/test/tenancy";
import { categories, products, productVariants } from "./schema";
import {
  countStoreProducts,
  getStoreProduct,
  listStoreBrands,
  listStoreCategoryTiles,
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
  it("shows a category without a picture with a photo buyers may see", async () => {
    const a = await createBusiness({ name: "Pictures" });
    const variants = [{ sku: "P1", price: 100 }];
    await seed(a.businessId, [
      { name: "Featured", featured: true, category: "Bags", variants },
      { name: "Newer", category: "Bags", variants: [{ sku: "P2", price: 100 }] },
      { name: "Hidden", hidden: true, category: "Bags", variants: [{ sku: "P3", price: 100 }] },
      { name: "Plain", category: "Boxes", variants: [{ sku: "P4", price: 100 }] },
    ]);
    const file = "00000000-0000-4000-8000-000000000001.webp";
    const photo = (name: string) =>
      admin().execute(sql`update products
        set images = array[business_id || '/' || id || '/' || ${file}::text]
        where business_id = ${a.businessId} and name = ${name}`);
    const id = async (name: string) =>
      (
        await admin().execute<{ id: string }>(
          sql`select id from products where business_id = ${a.businessId} and name = ${name}`,
        )
      )[0]!.id;
    const pictures = () =>
      withStore(a.slug, async (context) =>
        (await listStoreCategoryTiles(context)).map((tile) => tile.imagePath),
      );
    await photo("Hidden");
    expect(await pictures()).toEqual([null, null]);
    await photo("Newer");
    expect(await pictures()).toEqual([`${a.businessId}/${await id("Newer")}/${file}`, null]);
    await photo("Featured");
    expect(await pictures()).toEqual([`${a.businessId}/${await id("Featured")}/${file}`, null]);
    const own = `${a.businessId}/categories/${file}`;
    await admin().execute(
      sql`update categories set image_path = ${own} where business_id = ${a.businessId}`,
    );
    expect(await pictures()).toEqual([own, own]);
  });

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
      expect(await listStoreCategoryTiles(context)).toEqual([
        { name: "Cables", slug: "cables", imagePath: null, productCount: 1 },
      ]);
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
    expect((await names(a.slug, { featuredOnly: true })).names).toEqual(["Wall charger"]);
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
      [
        "brand",
        "coverPath",
        "id",
        "maxPrice",
        "minOrderQty",
        "minPrice",
        "name",
        "onlyVariantId",
        "outOfStock",
        "packSize",
        "tag",
        "unit",
      ].sort(),
    );
  });

  it("names the only variant of a single-variant product, for the card's cart button", async () => {
    const a = await createBusiness();
    await seed(a.businessId, [
      { name: "Cable", variants: [{ sku: "A1", price: 1_000 }] },
      {
        name: "Shirt",
        variants: [
          { sku: "S", price: 2_000 },
          { sku: "M", price: 2_000 },
        ],
      },
    ]);
    const rows = await withStore(
      a.slug,
      async (context) => (await listStoreProducts(context, all)).rows,
    );
    const cable = rows.find((row) => row.name === "Cable")!;
    const variant = await admin().execute<{ id: string }>(
      sql`select id from product_variants where business_id = ${a.businessId} and sku = 'A1'`,
    );
    expect(cable).toMatchObject({ onlyVariantId: variant[0]!.id, minOrderQty: 1, packSize: 1 });
    expect(rows.find((row) => row.name === "Shirt")!.onlyVariantId).toBeNull();
  });
});

async function productId(businessId: string, name: string) {
  const rows = await admin().execute<{ id: string }>(
    sql`select id from products where business_id = ${businessId} and name = ${name}`,
  );
  return rows[0]!.id;
}

describe("getStoreProduct", () => {
  it("returns an active product with its variants, category and buyer-safe fields only", async () => {
    const a = await createBusiness();
    await seed(a.businessId, [
      {
        name: "Polo shirt",
        brand: "Weave",
        category: "Shirts",
        variants: [
          { sku: "POLO-S", price: 150_000, stock: 3 },
          { sku: "POLO-M", price: 160_000, stock: null },
        ],
      },
    ]);
    const id = await productId(a.businessId, "Polo shirt");
    await admin().execute(sql`update products set option_names = array['Size'],
      description = 'Cotton', min_order_qty = 6, pack_size = 3 where id = ${id}`);
    await admin().execute(sql`update product_variants set options = jsonb_build_object('Size',
      split_part(sku, '-', 2)), barcode = '4790000000000' where product_id = ${id}`);

    const product = await withStore(a.slug, (context) =>
      getStoreProduct(context, id.toUpperCase()),
    );
    expect(product).toMatchObject({
      id,
      name: "Polo shirt",
      description: "Cotton",
      brand: "Weave",
      minOrderQty: 6,
      packSize: 3,
      optionNames: ["Size"],
      category: { name: "Shirts", slug: "shirts" },
    });
    expect(
      product!.variants.map((variant) => [variant.sku, variant.options, variant.stockQty]),
    ).toEqual([
      ["POLO-S", { Size: "S" }, 3],
      ["POLO-M", { Size: "M" }, null],
    ]);
    // Barcodes, timestamps, status and featured stay out of store data.
    expect(Object.keys(product!.variants[0]!).sort()).toEqual(
      ["id", "lowStockLevel", "options", "retailPrice", "sku", "stockQty"].sort(),
    );
    expect(Object.keys(product!).sort()).toEqual(
      [
        "brand",
        "category",
        "description",
        "id",
        "images",
        "minOrderQty",
        "name",
        "optionNames",
        "packSize",
        "tag",
        "unit",
        "variants",
      ].sort(),
    );
  });

  it("returns null for another store's, hidden, variant-less or malformed ids", async () => {
    const a = await createBusiness({ name: "A" });
    const b = await createBusiness({ name: "B" });
    await seed(a.businessId, [
      { name: "Hidden", hidden: true, variants: [{ sku: "A1", price: 1 }] },
      { name: "Bare", variants: [] },
    ]);
    await seed(b.businessId, [{ name: "Theirs", variants: [{ sku: "B1", price: 1 }] }]);
    const ids = [
      await productId(a.businessId, "Hidden"),
      await productId(a.businessId, "Bare"),
      await productId(b.businessId, "Theirs"),
      "not-a-uuid",
      "00000000-0000-4000-8000-000000000000",
    ];
    for (const id of ids) {
      expect(await withStore(a.slug, (context) => getStoreProduct(context, id))).toBeNull();
    }
    // B's own product is visible in B's store.
    expect(await withStore(b.slug, (context) => getStoreProduct(context, ids[2]!))).not.toBeNull();
  });
});
