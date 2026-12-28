// Catalog reads for store pages (M2). They run only inside withStore, where the store
// policies already limit rows to the store's active products; the filters here repeat
// that so the intent is plain and a policy mistake cannot widen a result.
import { and, asc, count, eq, inArray, sql, type SQL, type SQLWrapper } from "drizzle-orm";
import type { StoreContext } from "@/lib/tenancy";
import { variantLabel } from "./rules";
import { categories, products, productVariants } from "./schema";
import { storeSearch } from "./store-search";

/**
 * True for a product (its business and id columns) that has a variant. `offset 0` makes
 * Postgres look the variant up once per product. Without it, right after a large import,
 * it thinks the store is nearly empty and compares every product with every variant:
 * over 20 seconds a page for 3,000 products (store-speed.test.ts).
 */
function hasVariant(businessId: SQLWrapper, productId: SQLWrapper): SQL {
  return sql`exists (select 1 from product_variants v
    where v.business_id = ${businessId} and v.product_id = ${productId} offset 0)`;
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** How many products the store shows: active, with at least one variant. */
export async function countStoreProducts({ tx, storeId }: StoreContext): Promise<number> {
  const [row] = await tx
    .select({ total: count() })
    .from(products)
    .where(
      and(
        eq(products.businessId, storeId),
        eq(products.status, "active"),
        hasVariant(products.businessId, products.id),
      ),
    );
  return row?.total ?? 0;
}

export type StoreProductFilter = {
  search: string;
  categorySlug: string | null;
  brand: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  inStock: boolean;
  /** Only products the business marks as featured (home page section). */
  featuredOnly?: boolean;
  /** Only these products (trade prices pick the page; see listStoreProductCards). */
  productIds?: string[];
  sort: "featured" | "newest" | "price_asc" | "price_desc";
  limit: number;
  offset: number;
};

export type StoreProductCard = {
  id: string;
  name: string;
  brand: string;
  tag: string;
  coverPath: string | null;
  /** Lowest and highest Retail price of its variants, in cents. */
  minPrice: number;
  maxPrice: number;
  /** Every variant tracks stock and is at zero; an untracked variant counts as available. */
  outOfStock: boolean;
  /** The variant, when the product has only one, so the card can add it to the cart. */
  onlyVariantId: string | null;
  /** What one price buys; the minimum and pack size count it. */
  unit: string;
  minOrderQty: number;
  packSize: number;
};

type CardRecord = {
  id: string;
  name: string;
  brand: string;
  tag: string;
  cover_path: string | null;
  min_price: string | number;
  max_price: string | number;
  out_of_stock: boolean;
  only_variant_id: string | null;
  unit: string;
  min_order_qty: number;
  pack_size: number;
  total: string | number;
};

const storeOrder = {
  featured: sql`search_rank, featured desc, created_at desc, id`,
  newest: sql`created_at desc, id`,
  price_asc: sql`min_price asc, created_at desc, id`,
  price_desc: sql`min_price desc, created_at desc, id`,
} satisfies Record<StoreProductFilter["sort"], SQL>;

/**
 * One page of the store's active products with at least one variant, with the
 * matching total. Every word of a search must match (storeSearch), and the "featured"
 * order puts the best matches first; price bounds apply to a product's lowest Retail price.
 */
export async function listStoreProducts(
  { tx, storeId }: StoreContext,
  filter: StoreProductFilter,
): Promise<{ rows: StoreProductCard[]; total: number }> {
  const where: SQL[] = [sql`p.business_id = ${storeId}`, sql`p.status = 'active'`];
  const search = storeSearch(filter.search);
  if (search) {
    where.push(search.where);
    // Compiling this query takes Postgres longer than running it: at 5,000 products a
    // search took 0.9 s with it and 0.25 s without. For this transaction only.
    await tx.execute(sql`select set_config('jit', 'off', true)`);
  }
  if (filter.categorySlug) {
    where.push(sql`p.category_id = (
      select c.id from categories c where c.business_id = p.business_id and c.slug = ${filter.categorySlug})`);
  }
  if (filter.brand) where.push(sql`lower(p.brand) = lower(${filter.brand})`);
  if (filter.featuredOnly) where.push(sql`p.featured`);
  if (filter.productIds) {
    const ids = filter.productIds.filter((id) => uuidPattern.test(id));
    where.push(sql`p.id = any (${`{${ids.join(",")}}`}::uuid[])`);
  }
  const having: SQL[] = [sql`true`];
  if (filter.minPrice !== null) having.push(sql`min_price >= ${filter.minPrice}`);
  if (filter.maxPrice !== null) having.push(sql`min_price <= ${filter.maxPrice}`);
  if (filter.inStock) having.push(sql`not out_of_stock`);
  const records = await tx.execute<CardRecord>(sql`
    with cards as (
      select p.id, p.name, p.brand, p.tag, p.images[1] as cover_path, p.featured, p.created_at,
        v.min_price, v.max_price, v.out_of_stock, v.only_variant_id, p.unit, p.min_order_qty,
        p.pack_size, ${search?.rank ?? sql`0`} as search_rank
      from products p
      cross join lateral (
        select min(pv.retail_price) as min_price, max(pv.retail_price) as max_price,
          -- Untracked stock (null) counts as available, so only every variant at zero is out.
          coalesce(bool_and(pv.stock_qty is not null and pv.stock_qty <= 0), false)
            as out_of_stock,
          case when count(*) = 1 then (array_agg(pv.id))[1] end as only_variant_id
        from product_variants pv
        where pv.business_id = p.business_id and pv.product_id = p.id
      ) v
      ${search?.join ?? sql``}
      where ${sql.join(where, sql` and `)} and v.min_price is not null
    )
    select id, name, brand, tag, cover_path, min_price, max_price, out_of_stock, only_variant_id,
      unit, min_order_qty, pack_size, count(*) over () as total
    from cards
    where ${sql.join(having, sql` and `)}
    order by ${storeOrder[filter.sort]}
    limit ${filter.limit} offset ${filter.offset}`);
  // A page past the end returns no rows, and so no total; it shows as empty.
  const total = records.length > 0 ? Number(records[0]!.total) : 0;
  return {
    total,
    rows: records.map((record) => ({
      id: record.id,
      name: record.name,
      brand: record.brand,
      tag: record.tag,
      coverPath: record.cover_path,
      minPrice: Number(record.min_price),
      maxPrice: Number(record.max_price),
      outOfStock: record.out_of_stock,
      onlyVariantId: record.only_variant_id,
      unit: record.unit,
      minOrderQty: record.min_order_qty,
      packSize: record.pack_size,
    })),
  };
}

/**
 * Cards for the given products of the store, in the given order. Products that are
 * hidden, have no variants or belong to another store are left out.
 */
export async function listStoreProductCards(
  context: StoreContext,
  productIds: string[],
): Promise<StoreProductCard[]> {
  if (productIds.length === 0) return [];
  const { rows } = await listStoreProducts(context, {
    search: "",
    categorySlug: null,
    brand: null,
    minPrice: null,
    maxPrice: null,
    inStock: false,
    productIds,
    sort: "newest",
    limit: productIds.length,
    offset: 0,
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  return productIds.flatMap((id) => byId.get(id) ?? []);
}

/** Variant ids by product, for the given active products of the store. */
export async function listStoreVariantIds(
  { tx, storeId }: StoreContext,
  productIds: string[],
): Promise<Map<string, string[]>> {
  const ids = productIds.filter((id) => uuidPattern.test(id));
  if (ids.length === 0) return new Map();
  const rows = await tx.execute<{ product_id: string; variant_ids: string[] }>(sql`
    select v.product_id, array_agg(v.id::text) as variant_ids
    from product_variants v
    join products p on p.business_id = v.business_id and p.id = v.product_id
    where v.business_id = ${storeId} and p.status = 'active'
      and v.product_id = any (${`{${ids.join(",")}}`}::uuid[])
    group by v.product_id`);
  return new Map(rows.map((row) => [row.product_id, row.variant_ids]));
}

export type StoreCategory = { name: string; slug: string };

/** The store's categories that have an active product, in the business's order. */
export async function listStoreCategories({ tx, storeId }: StoreContext): Promise<StoreCategory[]> {
  return tx
    .select({ name: categories.name, slug: categories.slug })
    .from(categories)
    .where(
      and(
        eq(categories.businessId, storeId),
        sql`exists (select 1 from products p where p.business_id = ${categories.businessId}
          and p.category_id = ${categories.id} and p.status = 'active'
          and ${hasVariant(sql`p.business_id`, sql`p.id`)})`,
      ),
    )
    .orderBy(asc(categories.position), asc(categories.name));
}

export type StoreCategoryTile = StoreCategory & { imagePath: string | null; productCount: number };

/** Category tiles for the store home: categories with active products, with their counts. */
export async function listStoreCategoryTiles({
  tx,
  storeId,
}: StoreContext): Promise<StoreCategoryTile[]> {
  const rows = await tx.execute<{
    name: string;
    slug: string;
    image_path: string | null;
    product_count: string | number;
  }>(sql`
    select c.name, c.slug, c.image_path, count(p.id) as product_count
    from categories c
    join products p on p.business_id = c.business_id and p.category_id = c.id
      and p.status = 'active'
      and ${hasVariant(sql`p.business_id`, sql`p.id`)}
    where c.business_id = ${storeId}
    group by c.id
    order by c.position, c.name`);
  return rows.map((row) => ({
    name: row.name,
    slug: row.slug,
    imagePath: row.image_path,
    productCount: Number(row.product_count),
  }));
}

/** Brands of the store's active products, alphabetical, at most 200. Spellings that differ only in case show once, capitalised first (byte order, so every database agrees). */
export async function listStoreBrands({ tx, storeId }: StoreContext): Promise<string[]> {
  const rows = await tx.execute<{ brand: string }>(sql`
    select min(p.brand collate "C") as brand from products p
    where p.business_id = ${storeId} and p.status = 'active' and p.brand <> ''
      and ${hasVariant(sql`p.business_id`, sql`p.id`)}
    group by lower(p.brand) order by lower(p.brand) limit 200`);
  return rows.map((row) => row.brand);
}

export type StoreProductVariant = {
  id: string;
  sku: string;
  options: Record<string, string>;
  /** Retail price in cents. */
  retailPrice: number;
  /** Null when the business does not track stock for this variant. */
  stockQty: number | null;
  lowStockLevel: number | null;
};

export type StoreProductDetail = {
  id: string;
  name: string;
  description: string;
  brand: string;
  tag: string;
  unit: string;
  packSize: number;
  minOrderQty: number;
  images: string[];
  optionNames: string[];
  category: StoreCategory | null;
  variants: StoreProductVariant[];
};

/**
 * One active product of the store with its variants in order, or null when the
 * id is malformed, belongs to another store, is hidden or has no variants.
 */
export async function getStoreProduct(
  { tx, storeId }: StoreContext,
  productId: string,
): Promise<StoreProductDetail | null> {
  if (!uuidPattern.test(productId)) return null;
  const [product] = await tx
    .select({
      id: products.id,
      name: products.name,
      description: products.description,
      brand: products.brand,
      tag: products.tag,
      unit: products.unit,
      packSize: products.packSize,
      minOrderQty: products.minOrderQty,
      images: products.images,
      optionNames: products.optionNames,
      categoryId: products.categoryId,
    })
    .from(products)
    .where(
      and(
        eq(products.businessId, storeId),
        eq(products.id, productId),
        eq(products.status, "active"),
      ),
    );
  if (!product) return null;
  const variants = await tx
    .select({
      id: productVariants.id,
      sku: productVariants.sku,
      options: productVariants.options,
      retailPrice: productVariants.retailPrice,
      stockQty: productVariants.stockQty,
      lowStockLevel: productVariants.lowStockLevel,
    })
    .from(productVariants)
    .where(and(eq(productVariants.businessId, storeId), eq(productVariants.productId, product.id)))
    .orderBy(asc(productVariants.position), asc(productVariants.createdAt));
  if (variants.length === 0) return null;
  const [category] = product.categoryId
    ? await tx
        .select({ name: categories.name, slug: categories.slug })
        .from(categories)
        .where(and(eq(categories.businessId, storeId), eq(categories.id, product.categoryId)))
    : [];
  const { categoryId, ...fields } = product;
  void categoryId;
  return { ...fields, category: category ?? null, variants };
}

/** The most cart lines read in one call. */
export const maxCartVariants = 100;

export type StoreCartVariant = {
  variantId: string;
  productId: string;
  productName: string;
  variantLabel: string;
  sku: string;
  unit: string;
  packSize: number;
  minOrderQty: number;
  image: string | null;
  /** Retail price in cents. */
  retailPrice: number;
  /** Null when the business does not track stock for this variant. */
  stockQty: number | null;
  lowStockLevel: number | null;
};

/**
 * The store's variants with these ids that buyers can order now (active products
 * only), for the cart. Malformed and unknown ids are left out, as are ids past the
 * first maxCartVariants.
 */
export async function getStoreCartVariants(
  { tx, storeId }: StoreContext,
  variantIds: readonly string[],
): Promise<StoreCartVariant[]> {
  const ids = [...new Set(variantIds.map((id) => id.toLowerCase()))]
    .filter((id) => uuidPattern.test(id))
    .slice(0, maxCartVariants);
  if (ids.length === 0) return [];
  const rows = await tx
    .select({
      variantId: productVariants.id,
      productId: products.id,
      productName: products.name,
      optionNames: products.optionNames,
      options: productVariants.options,
      sku: productVariants.sku,
      unit: products.unit,
      packSize: products.packSize,
      minOrderQty: products.minOrderQty,
      images: products.images,
      retailPrice: productVariants.retailPrice,
      stockQty: productVariants.stockQty,
      lowStockLevel: productVariants.lowStockLevel,
    })
    .from(productVariants)
    .innerJoin(
      products,
      and(
        eq(products.businessId, productVariants.businessId),
        eq(products.id, productVariants.productId),
      ),
    )
    .where(
      and(
        eq(productVariants.businessId, storeId),
        eq(products.status, "active"),
        inArray(productVariants.id, ids),
      ),
    );
  return rows.map(({ optionNames, options, images, ...row }) => ({
    ...row,
    variantLabel: variantLabel(optionNames, options),
    image: images[0] ?? null,
  }));
}
