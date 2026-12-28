import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { withStore } from "@/lib/tenancy";
import { admin, createBusiness } from "@/test/tenancy";
import { applyBulkChange } from "./bulk";
import { exportProductRows } from "./queries";
import {
  countStoreProducts,
  listStoreBrands,
  listStoreCategories,
  listStoreCategoryTiles,
  listStoreProducts,
} from "./store";

// Right after a large import, Postgres does not know yet that the business has thousands
// of products. A plan that compares every product with every variant then took many
// seconds per page (found by running the live test script, 2026-12-22).
it(
  "reads a store and changes prices quickly right after a large import",
  { timeout: 60_000 },
  async () => {
    const other = await createBusiness({ name: "Known To Postgres" });
    const a = await createBusiness({ name: "Fresh Import" });
    const fill = (businessId: string, count: number) => sql`
    with kinds as (
      insert into categories (business_id, name, slug)
      select ${businessId}::uuid, 'Range ' || g, 'range-' || g from generate_series(1, 5) g
      returning id, slug
    ), made as (
      insert into products (business_id, name, brand, category_id)
      select ${businessId}::uuid, 'Item ' || g, 'Brand ' || g % 6,
        (select id from kinds where slug = 'range-' || (1 + g % 5))
      from generate_series(1, ${count}::int) g
      returning id
    )
    insert into product_variants (business_id, product_id, sku, retail_price)
    select ${businessId}::uuid, id, id::text, 100000 from made`;
    // One transaction, so the new rows stay invisible to automatic statistics until the end.
    await admin().execute(fill(other.businessId, 200));
    await admin().execute(sql`analyze products, product_variants, categories`);
    await admin().execute(fill(a.businessId, 3_000));
    const [list] = await admin().execute<{ id: string }>(sql`
    insert into price_lists (business_id, name, label)
    values (${a.businessId}, 'Reseller', 'Reseller price') returning id`);

    const started = performance.now();
    await withStore(a.slug, async (store) => {
      expect(await countStoreProducts(store)).toBe(3_000);
      expect(await listStoreCategories(store)).toHaveLength(5);
      const tiles = await listStoreCategoryTiles(store);
      expect(tiles.map((tile) => tile.productCount)).toEqual([600, 600, 600, 600, 600]);
      expect(await listStoreBrands(store)).toHaveLength(6);
      const page = await listStoreProducts(store, {
        search: "",
        categorySlug: "range-1",
        brand: null,
        minPrice: null,
        maxPrice: null,
        inStock: true,
        sort: "newest",
        limit: 24,
        offset: 0,
      });
      expect(page.total).toBe(600);
    });
    // About 0.3 s; the slow plan took over 20 s.
    expect(performance.now() - started).toBeLessThan(3_000);

    const searched = performance.now();
    await withStore(a.slug, async (store) => {
      const page = await listStoreProducts(store, {
        search: "2 range item brand",
        categorySlug: null,
        brand: null,
        minPrice: null,
        maxPrice: null,
        inStock: false,
        sort: "featured",
        limit: 24,
        offset: 0,
      });
      expect(page.total).toBeGreaterThan(600);
    });
    const searchTime = performance.now() - searched;
    expect(searchTime).toBeLessThan(1_000);

    const everything = {
      search: "",
      category: null,
      status: null,
      stock: null,
      priceList: null,
      page: 1,
      perPage: 25,
    } as const;
    const change = performance.now();
    const page = await exportProductRows(a.businessId, a.userId, everything, (path) => path);
    expect(page).toMatchObject({ totals: { products: 3_000 } });
    expect(
      await applyBulkChange(
        a.businessId,
        a.userId,
        { kind: "filter", query: everything },
        { kind: "listPrice", listId: list!.id, cents: 90_000 },
      ),
    ).toEqual({ products: 3_000, prices: 3_000 });
    // About 4 s; the slow plans took 35 s and 15 s.
    expect(performance.now() - change).toBeLessThan(12_000);
  },
);
