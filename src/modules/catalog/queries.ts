import { and, asc, count, eq, inArray, sql, type SQL } from "drizzle-orm";
import { withBusiness, type BusinessContext } from "@/lib/tenancy";
import type { Transaction } from "@/lib/db";
import { moneyForExport } from "@/lib/money";
import {
  enteredPricesIn,
  hasEnteredPrice,
  type EnteredPrices,
} from "@/modules/pricing/price-entries";
import { likePattern, type ProductListQuery, type StockState } from "./rules";
import { categories, products, productVariants, type ProductStatus } from "./schema";

// Read functions of the catalog module. Everything runs inside withBusiness, so
// row-level security limits every query to the current business.

export type ProductListRow = {
  id: string;
  name: string;
  brand: string;
  status: ProductStatus;
  coverPath: string | null;
  categoryName: string | null;
  variantCount: number;
  firstSku: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  /** Sum of tracked stock, or null when no variant tracks stock. */
  stockTotal: number | null;
  stockState: StockState;
};

export type ProductTotals = {
  products: number;
  active: number;
  hidden: number;
  low: number;
  out: number;
};

/**
 * One row per product with its variants summarised. A product's stock state is
 * "untracked" when no variant has a stock number, "out" when every tracked variant
 * is at zero, "low" when any tracked variant is at or below its low stock level or
 * at zero, and "in_stock" otherwise.
 */
function productSummary(where: SQL) {
  return sql`
    select p.id, p.name, p.brand, p.status, p.images[1] as cover_path, p.created_at,
      c.name as category_name, v.variant_count, v.first_sku, v.min_price, v.max_price,
      v.stock_total,
      case
        when not v.tracked then 'untracked'
        when v.all_out then 'out'
        when v.any_low then 'low'
        else 'in_stock'
      end as stock_state
    from products p
    left join categories c on c.business_id = p.business_id and c.id = p.category_id
    cross join lateral (
      select count(*)::int as variant_count,
        (array_agg(pv.sku order by pv.position, pv.created_at))[1] as first_sku,
        min(pv.retail_price) as min_price,
        max(pv.retail_price) as max_price,
        sum(pv.stock_qty)::bigint as stock_total,
        coalesce(bool_or(pv.stock_qty is not null), false) as tracked,
        coalesce(bool_and(pv.stock_qty = 0) filter (where pv.stock_qty is not null), false) as all_out,
        coalesce(
          bool_or(pv.stock_qty = 0 or pv.stock_qty <= pv.low_stock_level)
            filter (where pv.stock_qty is not null),
          false
        ) as any_low
      from product_variants pv
      where pv.business_id = p.business_id and pv.product_id = p.id
    ) v
    where ${where}`;
}

function listFilters(query: ProductListQuery): SQL {
  const parts: SQL[] = [sql`true`];
  if (query.search) {
    const pattern = likePattern(query.search);
    parts.push(sql`(
      p.name ilike ${pattern} or p.brand ilike ${pattern} or exists (
        select 1 from product_variants s
        where s.business_id = p.business_id and s.product_id = p.id
          and (s.sku ilike ${pattern} or s.barcode ilike ${pattern})
      )
    )`);
  }
  if (query.category === "none") parts.push(sql`p.category_id is null`);
  else if (query.category) parts.push(sql`p.category_id = ${query.category}::uuid`);
  if (query.status) parts.push(sql`p.status = ${query.status}`);
  if (query.priceList) {
    // Pricing owns the prices table; it supplies the condition (docs/rules/modules.md).
    parts.push(sql`exists (
      select 1 from product_variants pv
      where pv.business_id = p.business_id and pv.product_id = p.id
        and ${hasEnteredPrice(sql`pv.business_id`, sql`pv.id`, query.priceList)}
    )`);
  }
  return sql.join(parts, sql` and `);
}

/**
 * Ids of the products matching the list filters, for bulk changes, newest first. At most
 * `limit` ids; callers pass one more than they allow to detect too many. Catalog-internal:
 * runs in the caller's own withBusiness transaction, so other modules must not call it.
 */
export async function matchingProductIds(
  tx: BusinessContext["tx"],
  businessId: string,
  query: ProductListQuery,
  limit: number,
): Promise<string[]> {
  const stock = query.stock ? sql`s.stock_state = ${query.stock}` : sql`true`;
  const filters = sql`p.business_id = ${businessId}::uuid and ${listFilters(query)}`;
  const rows = await tx.execute<{ id: string }>(sql`
    select s.id from (${productSummary(filters)}) s
    where ${stock}
    order by s.created_at desc, s.id
    limit ${limit}`);
  return rows.map((row) => row.id);
}

type SummaryRecord = {
  id: string;
  name: string;
  brand: string;
  status: ProductStatus;
  cover_path: string | null;
  category_name: string | null;
  variant_count: number;
  first_sku: string | null;
  min_price: string | number | null;
  max_price: string | number | null;
  stock_total: string | number | null;
  stock_state: StockState;
  total: string | number;
};

const toNumber = (value: string | number | null) => (value === null ? null : Number(value));

/** One page of products matching the filters, newest first, with the matching total. */
export function listProducts(
  businessId: string,
  userId: string,
  query: ProductListQuery,
): Promise<{ rows: ProductListRow[]; total: number }> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const stock = query.stock ? sql`stock_state = ${query.stock}` : sql`true`;
    const offset = (query.page - 1) * query.perPage;
    const records = await tx.execute<SummaryRecord>(sql`
      with summary as (${productSummary(listFilters(query))})
      select *, count(*) over () as total from summary
      where ${stock}
      order by created_at desc, id
      limit ${query.perPage} offset ${offset}`);
    let total = records.length > 0 ? Number(records[0]!.total) : 0;
    if (records.length === 0 && offset > 0) {
      // A page past the end: still report how many products match.
      const [count] = await tx.execute<{ total: string | number }>(sql`
        with summary as (${productSummary(listFilters(query))})
        select count(*) as total from summary where ${stock}`);
      total = Number(count?.total ?? 0);
    }
    return {
      total,
      rows: records.map((record) => ({
        id: record.id,
        name: record.name,
        brand: record.brand,
        status: record.status,
        coverPath: record.cover_path,
        categoryName: record.category_name,
        variantCount: record.variant_count,
        firstSku: record.first_sku,
        minPrice: toNumber(record.min_price),
        maxPrice: toNumber(record.max_price),
        stockTotal: toNumber(record.stock_total),
        stockState: record.stock_state,
      })),
    };
  });
}

/** The variants of these products with their Retail prices, for price list columns. */
export async function variantRetailPrices(
  businessId: string,
  userId: string,
  productIds: readonly string[],
): Promise<{ productId: string; variantId: string; retailPrice: number }[]> {
  if (productIds.length === 0) return [];
  return withBusiness(businessId, userId, ({ tx }) =>
    tx
      .select({
        productId: productVariants.productId,
        variantId: productVariants.id,
        retailPrice: productVariants.retailPrice,
      })
      .from(productVariants)
      .where(
        and(
          eq(productVariants.businessId, businessId),
          inArray(productVariants.productId, [...productIds]),
        ),
      ),
  );
}

/**
 * The current minimum order and pack size for these variants, read inside the
 * caller's transaction (orders checks a seller's edit against them). Variants that
 * no longer exist are left out.
 */
export async function variantQuantityRules(
  tx: Transaction,
  businessId: string,
  variantIds: readonly string[],
): Promise<Map<string, { unit: string; minOrderQty: number; packSize: number }>> {
  if (variantIds.length === 0) return new Map();
  const rows = await tx
    .select({
      variantId: productVariants.id,
      unit: products.unit,
      minOrderQty: products.minOrderQty,
      packSize: products.packSize,
    })
    .from(productVariants)
    .innerJoin(
      products,
      and(eq(products.businessId, businessId), eq(products.id, productVariants.productId)),
    )
    .where(
      and(eq(productVariants.businessId, businessId), inArray(productVariants.id, [...variantIds])),
    );
  return new Map(rows.map(({ variantId, ...rule }) => [variantId, rule]));
}

/** Counts for the stat cards above the products list. */
export function productTotals(businessId: string, userId: string): Promise<ProductTotals> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx.execute<Record<keyof ProductTotals, string | number>>(sql`
      with summary as (${productSummary(sql`true`)})
      select count(*) as products,
        count(*) filter (where status = 'active') as active,
        count(*) filter (where status = 'hidden') as hidden,
        count(*) filter (where stock_state = 'low') as low,
        count(*) filter (where stock_state = 'out') as out
      from summary`);
    return {
      products: Number(row?.products ?? 0),
      active: Number(row?.active ?? 0),
      hidden: Number(row?.hidden ?? 0),
      low: Number(row?.low ?? 0),
      out: Number(row?.out ?? 0),
    };
  });
}

/** How many products buyers can see are marked as featured. */
export function countFeaturedProducts(businessId: string, userId: string): Promise<number> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const [row] = await tx
      .select({ count: count() })
      .from(products)
      .where(
        and(
          eq(products.businessId, businessId),
          eq(products.featured, true),
          eq(products.status, "active"),
        ),
      );
    return row?.count ?? 0;
  });
}

/** Product names by id, for reports that hold only product ids (Analytics). */
export async function productNames(
  businessId: string,
  userId: string,
  productIds: readonly string[],
): Promise<Map<string, string>> {
  const found = await linkedProducts(businessId, userId, productIds);
  return new Map([...found].map(([id, { name }]) => [id, name]));
}

/** Products by id for links to them: the name, and whether buyers can't open it. */
export function linkedProducts(
  businessId: string,
  userId: string,
  productIds: readonly string[],
): Promise<Map<string, { name: string; hidden: boolean }>> {
  const ids = [...new Set(productIds)].slice(0, 200);
  if (ids.length === 0) return Promise.resolve(new Map());
  return withBusiness(businessId, userId, async ({ tx }) => {
    const rows = await tx
      .select({ id: products.id, name: products.name, status: products.status })
      .from(products)
      .where(and(eq(products.businessId, businessId), inArray(products.id, ids)));
    return new Map(
      rows.map((row) => [row.id, { name: row.name, hidden: row.status !== "active" }]),
    );
  });
}

/** Products matching a search by name, brand, SKU or barcode; names that start with it first. */
export function searchProducts(
  businessId: string,
  userId: string,
  text: string,
  limit: number,
): Promise<{ id: string; name: string; sku: string | null; status: ProductStatus }[]> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const pattern = likePattern(text);
    const rows = await tx.execute<{
      id: string;
      name: string;
      sku: string | null;
      status: ProductStatus;
    }>(sql`
      select p.id, p.name, p.status, v.sku
      from products p
      left join lateral (
        -- The SKU that matched, else the first one.
        select s.sku, s.sku ilike ${pattern} or s.barcode ilike ${pattern} as matched
        from product_variants s
        where s.business_id = p.business_id and s.product_id = p.id
        order by matched desc nulls last, s.position, s.created_at
        limit 1
      ) v on true
      where p.business_id = ${businessId}
        and (p.name ilike ${pattern} or p.brand ilike ${pattern} or v.matched)
      order by p.name ilike ${pattern.slice(1)} desc, p.name, p.id
      limit ${limit}`);
    return [...rows];
  });
}

export type CategoryOption = { id: string; name: string };

/** Categories in display order, for filters and pickers. */
export function listCategoryOptions(businessId: string, userId: string): Promise<CategoryOption[]> {
  return withBusiness(businessId, userId, ({ tx }) =>
    tx
      .select({ id: categories.id, name: categories.name })
      .from(categories)
      .orderBy(asc(categories.position), asc(categories.name)),
  );
}

/** Export size limits. Pages keep each server response well under the host's 4.5 MB cap. */
export const exportLimits = { maxRows: 20_000, pageRows: 2_000, pageBytes: 3_000_000 };
export type ExportLimits = typeof exportLimits;

/** Export columns, in the import's own field order and labels, so a file imports back. */
export const exportFields = [
  "groupId",
  "name",
  "sku",
  "option1Name",
  "option1Value",
  "option2Name",
  "option2Value",
  "retailPrice",
  "stockQty",
  "lowStockLevel",
  "barcode",
  "category",
  "brand",
  "description",
  "tag",
  "unit",
  "packSize",
  "minOrderQty",
  "status",
  "imageUrls",
] as const;

/** A price list other than Retail, exported as a "Price: {name}" column. */
export type ExportPriceList = { id: string; name: string };

type ExportRecord = {
  product_id: string;
  variant_id: string;
  name: string;
  description: string;
  brand: string;
  tag: string;
  unit: string;
  pack_size: number;
  min_order_qty: number;
  status: ProductStatus;
  option_names: string[];
  images: string[];
  category_name: string | null;
  sku: string;
  barcode: string;
  options: Record<string, string>;
  retail_price: string | number;
  stock_qty: number | null;
  low_stock_level: number | null;
};

export type ExportPage =
  | { tooMany: true }
  | {
      tooMany: false;
      rows: string[][];
      /** Where the next page starts, or null on the last page. */
      nextOffset: number | null;
      /** Only on the first page: how many rows and products the whole export holds. */
      totals: { rows: number; products: number } | null;
      /** Whether these rows hold photos, and photos of hidden products. */
      photos: boolean;
      hiddenPhotos: boolean;
    };

/**
 * One page of the export: a row of text per variant for the products matching the list
 * filters, newest product first, in `exportFields` order, from `offset`. A page ends at
 * `pageRows` rows or `pageBytes` of text. Image cells hold links built with
 * `imageUrl`. After them comes one column per list in `lists`, holding the
 * variant's entered price in that list, or nothing when the list's rule applies.
 * The first page refuses when more than `maxRows` rows match.
 */
export function exportProductRows(
  businessId: string,
  userId: string,
  query: ProductListQuery,
  imageUrl: (path: string) => string,
  lists: readonly ExportPriceList[] = [],
  offset = 0,
  limits: ExportLimits = exportLimits,
): Promise<ExportPage> {
  return withBusiness(businessId, userId, async ({ tx }) => {
    const stock = query.stock ? sql`s.stock_state = ${query.stock}` : sql`true`;
    const filters = sql`p.business_id = ${businessId}::uuid and ${listFilters(query)}`;
    // `offset 0` looks each product's rows up by id. Without it, right after a large
    // import, Postgres thinks there are few products and compares each with every variant.
    const from = sql`
      from summary s
      cross join lateral (
        select * from products
        where business_id = ${businessId}::uuid and id = s.id offset 0
      ) p
      cross join lateral (
        select * from product_variants
        where business_id = p.business_id and product_id = p.id offset 0
      ) v
      where ${stock}`;
    let totals: { rows: number; products: number } | null = null;
    if (offset === 0) {
      const [count] = await tx.execute<{ rows: number; products: number }>(sql`
        with summary as (${productSummary(filters)})
        select count(*)::int as rows, count(distinct p.id)::int as products ${from}`);
      totals = { rows: count?.rows ?? 0, products: count?.products ?? 0 };
      if (totals.rows > limits.maxRows) return { tooMany: true };
    }
    const records = await tx.execute<ExportRecord>(sql`
      with summary as (${productSummary(filters)})
      select p.id as product_id, p.name, p.description, p.brand, p.tag, p.unit, p.pack_size,
        p.min_order_qty, p.status, p.option_names, p.images, s.category_name,
        v.id as variant_id, v.sku, v.barcode, v.options, v.retail_price, v.stock_qty, v.low_stock_level
      ${from}
      order by s.created_at desc, s.id, v.position, v.id
      limit ${limits.pageRows + 1} offset ${offset}`);
    const page = records.slice(0, limits.pageRows);
    const entered =
      lists.length > 0
        ? await enteredPricesIn(
            tx,
            businessId,
            page.map((record) => record.variant_id),
          )
        : new Map<string, EnteredPrices>();
    const rows: string[][] = [];
    let bytes = 0;
    for (const record of page) {
      const own = entered.get(record.variant_id) ?? {};
      const row = [
        ...exportRow(record, imageUrl),
        ...lists.map((list) =>
          own[list.id] === undefined ? "" : moneyForExport(Number(own[list.id])),
        ),
      ];
      const size = row.reduce((sum, cell) => sum + Buffer.byteLength(cell) + 4, 0);
      if (rows.length > 0 && bytes + size > limits.pageBytes) break;
      rows.push(row);
      bytes += size;
    }
    const more = rows.length < records.length;
    const withPhotos = page.slice(0, rows.length).filter((record) => record.images.length > 0);
    return {
      tooMany: false,
      rows,
      nextOffset: more ? offset + rows.length : null,
      totals,
      photos: withPhotos.length > 0,
      hiddenPhotos: withPhotos.some((record) => record.status === "hidden"),
    };
  });
}

function exportRow(record: ExportRecord, imageUrl: (path: string) => string): string[] {
  const option = (index: number) => {
    const name = record.option_names[index];
    if (!name) return ["", ""];
    return [name, Object.hasOwn(record.options, name) ? String(record.options[name]) : ""];
  };
  const [option1Name, option1Value] = option(0);
  const [option2Name, option2Value] = option(1);
  const values: Record<(typeof exportFields)[number], string> = {
    // The product id keeps variants together on re-import, even when two products share a name.
    groupId: record.option_names.length > 0 ? record.product_id : "",
    name: record.name,
    sku: record.sku,
    option1Name: option1Name!,
    option1Value: option1Value!,
    option2Name: option2Name!,
    option2Value: option2Value!,
    retailPrice: moneyForExport(Number(record.retail_price)),
    stockQty: record.stock_qty === null ? "" : String(record.stock_qty),
    lowStockLevel: record.low_stock_level === null ? "" : String(record.low_stock_level),
    barcode: record.barcode,
    category: record.category_name ?? "",
    brand: record.brand,
    description: record.description,
    tag: record.tag,
    unit: record.unit,
    packSize: String(record.pack_size),
    minOrderQty: String(record.min_order_qty),
    status: record.status,
    imageUrls: record.images.map(imageUrl).join(" "),
  };
  return exportFields.map((field) => values[field]);
}
