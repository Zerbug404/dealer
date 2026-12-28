import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { withStore } from "@/lib/tenancy";
import { admin, createBusiness } from "@/test/tenancy";
import { listStoreProducts, listStoreVariantIds, type StoreProductFilter } from "./store";
import { codeKey, searchWords } from "./store-search";

describe("searchWords", () => {
  it("splits on any spaces, once per word, and ignores lone marks", () => {
    expect(searchWords("  wall \u00a0 clock  Wall ")).toEqual(["wall", "clock"]);
    expect(searchWords("wall - clock")).toEqual(["wall", "clock"]);
    expect(searchWords("-")).toEqual(["-"]);
    expect(searchWords("")).toEqual([]);
    expect(searchWords("a b c d e f g h i j k l m n")).toHaveLength(12);
    expect(searchWords("Cafe\u0301")).toEqual(["caf\u00e9"]);
  });
  it("reads a code without its marks", () => {
    expect(codeKey("CLK-01/b 2.x_y")).toBe("clk01b2xy");
  });
});

type Seed = {
  name: string;
  brand?: string;
  category?: string;
  hidden?: boolean;
  featured?: boolean;
  variants: { sku: string; barcode?: string; options?: Record<string, string>; price?: number }[];
};

async function seed(businessId: string, items: Seed[]) {
  for (const [index, item] of items.entries()) {
    const [row] = await admin().execute<{ id: string }>(sql`
      with kind as (
        insert into categories (business_id, name, slug)
        select ${businessId}::uuid, ${item.category ?? ""}, ${`kind-${index}`}
        where ${item.category ?? ""} <> '' returning id)
      insert into products (business_id, name, brand, status, featured, category_id, created_at)
      values (${businessId}, ${item.name}, ${item.brand ?? ""},
        ${item.hidden ? "hidden" : "active"}, ${item.featured ?? false},
        (select id from kind), now() - make_interval(secs => ${index}))
      returning id`);
    for (const variant of item.variants) {
      await admin().execute(sql`
        insert into product_variants (business_id, product_id, sku, barcode, options, retail_price)
        values (${businessId}, ${row!.id}, ${variant.sku}, ${variant.barcode ?? ""},
          ${JSON.stringify(variant.options ?? {})}::jsonb, ${variant.price ?? 1_000})`);
    }
  }
}

const all: StoreProductFilter = {
  search: "",
  categorySlug: null,
  brand: null,
  minPrice: null,
  maxPrice: null,
  inStock: false,
  sort: "featured",
  limit: 24,
  offset: 0,
};

async function find(slug: string, search: string, filter: Partial<StoreProductFilter> = {}) {
  return withStore(slug, async (context) => {
    const page = await listStoreProducts(context, { ...all, ...filter, search });
    expect(page.total).toBe(page.rows.length);
    return page.rows.map((row) => row.name);
  });
}

describe("store search", () => {
  let slug: string;
  let rival: string;
  beforeAll(async () => {
    const a = await createBusiness({ name: "Search A" });
    const b = await createBusiness({ name: "Search B" });
    slug = a.slug;
    rival = b.slug;
    await seed(a.businessId, [
      {
        name: "Wall clock",
        brand: "Orient",
        category: "Home decor",
        variants: [{ sku: "CLK-01-B", barcode: "4791234567890", price: 5_000 }],
      },
      {
        name: "Cotton shirt",
        featured: true,
        variants: [
          { sku: "SHT-1", options: { Size: "XL", Colour: "Navy blue" } },
          { sku: "SHT-2", options: { Size: "M", Colour: "Maroon" } },
        ],
      },
      {
        name: "Battery for CLK-01-B",
        featured: true,
        variants: [{ sku: "A1-20", price: 9_000 }],
      },
      { name: "Clock shelf 50%", variants: [{ sku: "SHELF" }] },
      { name: "Cafe\u0301 mug", variants: [{ sku: "MUG" }] },
      { name: "Secret wall clock", hidden: true, variants: [{ sku: "SECRET-9" }] },
    ]);
    await seed(b.businessId, [
      { name: "Rival wall clock", brand: "Rivalbrand", variants: [{ sku: "RVL-77" }] },
    ]);
  });

  it("finds words in any order, across name, brand and category", async () => {
    expect(await find(slug, "clock wall")).toEqual(["Wall clock"]);
    expect(await find(slug, "ORIENT   clock")).toEqual(["Wall clock"]);
    expect(await find(slug, "decor orient")).toEqual(["Wall clock"]);
    expect(await find(slug, "wall shirt")).toEqual([]);
  });

  it("finds option values", async () => {
    expect(await find(slug, "shirt blue xl")).toEqual(["Cotton shirt"]);
    expect(await find(slug, "colour")).toEqual([]);
  });

  it("finds a SKU without its marks, and a barcode only when complete", async () => {
    expect(await find(slug, "clk01b")).toContain("Wall clock");
    expect(await find(slug, "clk 01 b")).toContain("Wall clock");
    expect(await find(slug, "sht 2")).toEqual(["Cotton shirt"]);
    expect(await find(slug, "s-h-e-l-f")).toEqual(["Clock shelf 50%"]);
    expect(await find(slug, "120")).toEqual(["Battery for CLK-01-B"]);
    expect(await find(slug, "12")).toEqual([]);
    expect(await find(slug, "4791234567890")).toEqual(["Wall clock"]);
    expect(await find(slug, "4 791234 567890")).toEqual(["Wall clock"]);
    expect(await find(slug, "479123456")).toEqual([]);
  });

  it("puts an exact code first, then names, unless another order is chosen", async () => {
    expect(await find(slug, "CLK-01-B")).toEqual(["Wall clock", "Battery for CLK-01-B"]);
    expect(await find(slug, "clk-01-b", { sort: "price_desc" })).toEqual([
      "Battery for CLK-01-B",
      "Wall clock",
    ]);
  });

  it("matches marks literally and any Unicode form", async () => {
    expect(await find(slug, "50%")).toEqual(["Clock shelf 50%"]);
    expect(await find(slug, "_")).toEqual([]);
    expect(await find(slug, "caf\u00e9")).toEqual(["Cafe\u0301 mug"]);
  });

  it("never finds hidden products or another store's", async () => {
    for (const search of ["secret", "secret9", "rival", "rvl77", "rivalbrand"]) {
      expect(await find(slug, search)).toEqual([]);
    }
    expect(await find(rival, "clock wall")).toEqual(["Rival wall clock"]);
  });

  it("lists variant ids of the store's own active products only", async () => {
    const rows = await admin().execute<{ id: string; name: string }>(sql`
      select p.id, p.name from products p join businesses b on b.id = p.business_id
      where b.slug in (${slug}, ${rival})`);
    const id = (name: string) => rows.find((row) => row.name === name)!.id;
    await withStore(slug, async (context) => {
      const found = await listStoreVariantIds(
        context,
        rows.map((row) => row.id),
      );
      expect(found.get(id("Cotton shirt"))).toHaveLength(2);
      expect(found.has(id("Secret wall clock"))).toBe(false);
      expect(found.has(id("Rival wall clock"))).toBe(false);
      expect(await listStoreVariantIds(context, [])).toEqual(new Map());
    });
  });
});
