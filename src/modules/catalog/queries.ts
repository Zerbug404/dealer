import { asc, sql, type SQL } from "drizzle-orm";
import { withBusiness } from "@/lib/tenancy";
import { likePattern, type ProductListQuery, type StockState } from "./rules";
import { categories, type ProductStatus } from "./schema";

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
  return sql.join(parts, sql` and `);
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
