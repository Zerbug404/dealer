import { Eye, EyeOff, Package, PackageX, Plus, Tags, TriangleAlert, Upload } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import {
  listCategoryOptions,
  listProducts,
  productTotals,
  variantRetailPrices,
  type CategoryOption,
  type ProductListRow,
} from "@/modules/catalog/queries";
import { getProductForEdit } from "@/modules/catalog/products";
import { enteredPricesFor } from "@/modules/pricing/price-entries";
import { listPriceLists, type PriceListRow } from "@/modules/pricing/price-lists";
import { resolvePrices } from "@/modules/pricing/rules";
import {
  parseProductListQuery,
  productListSearch,
  productPanelParam,
  type ProductListQuery,
  type StockState,
} from "@/modules/catalog/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Skeleton } from "@/ui/skeleton";
import { StatCard } from "@/ui/stat-card";
import { loadWorkspace } from "../workspace";
import {
  PageLink,
  PageSizeSelect,
  ProductFilters,
  ProductListBody,
  ProductListState,
} from "./product-filters";
import { ProductPanel, ProductPanelLoading, ProductPanelMissing } from "./product-panel";
import {
  PriceColumnCells,
  PriceColumnHeaders,
  PriceColumnLines,
  PriceColumns,
  PriceColumnsArea,
  PriceColumnsMenu,
  PriceRangeText,
  RetailLabel,
  type PriceRange,
} from "./price-columns";
import { BulkBar, BulkSelection, SelectPage, SelectProduct } from "./bulk-edit";
import { ExportMenu } from "./export-menu";
import { RowActions } from "./row-actions";

export const metadata: Metadata = { title: "Products · DEALER" };

const count = new Intl.NumberFormat("en-US");

const stockLabels: Record<StockState, string> = {
  in_stock: "In stock",
  low: "Low stock",
  out: "Out of stock",
  untracked: "Not tracked",
};

const stockTones: Record<StockState, BadgeTone> = {
  in_stock: "brand",
  low: "warning",
  out: "danger",
  untracked: "neutral",
};

function price(row: ProductListRow) {
  if (row.minPrice === null || row.maxPrice === null) return "No price";
  return <PriceRangeText range={{ min: row.minPrice, max: row.maxPrice }} />;
}

function StockBadge({ row }: { row: ProductListRow }) {
  if (row.stockState === "untracked") {
    return <span className="text-small text-text-secondary">Not tracked</span>;
  }
  return (
    <Badge tone={stockTones[row.stockState]} className="tabular-nums">
      {row.stockState === "in_stock" ? (
        count.format(row.stockTotal ?? 0)
      ) : (
        <>
          {stockLabels[row.stockState]} · {count.format(row.stockTotal ?? 0)}
        </>
      )}
    </Badge>
  );
}

function StatusBadge({ status }: { status: ProductListRow["status"] }) {
  return status === "active" ? (
    <Badge tone="brand">Active</Badge>
  ) : (
    <Badge tone="neutral">Hidden</Badge>
  );
}

function Thumb() {
  return (
    <div className="flex size-12 shrink-0 items-center justify-center rounded-md bg-muted text-text-secondary">
      <Package aria-hidden className="size-5" strokeWidth={1.5} />
    </div>
  );
}

function variantsLine(row: ProductListRow) {
  return row.variantCount > 1 ? `${row.variantCount} variants` : null;
}

type RowLinks = { slug: string; editHref: (id: string) => string };

function ProductTable({
  rows,
  links,
  ranges,
}: {
  rows: ProductListRow[];
  links: RowLinks;
  /** Each product's price range per price list, by product id. */
  ranges: Record<string, Record<string, PriceRange>>;
}) {
  return (
    <>
      <table className="hidden w-full text-left lg:table">
        <thead className="border-y border-border bg-bg text-small font-medium text-text-secondary">
          <tr>
            <th scope="col" className="w-16 py-1 pl-3">
              <SelectPage label="Select all products on this page" />
            </th>
            <th scope="col" className="py-3 pr-5 pl-1 font-medium">
              Product
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              SKU
            </th>
            <th
              scope="col"
              className="hidden px-3 py-3 font-medium xl:group-data-no-price-columns/prices:table-cell"
            >
              Category
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Stock
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Retail
            </th>
            <PriceColumnHeaders />
            <th scope="col" className="px-3 py-3 font-medium">
              Status
            </th>
            <th scope="col" className="w-16 py-3 pr-3">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {rows.map((row) => (
            <tr key={row.id} className="h-16 has-checked:bg-brand-50">
              <td className="py-2 pl-3">
                <SelectProduct id={row.id} name={row.name} />
              </td>
              <td className="py-2 pr-5 pl-1">
                <div className="flex items-center gap-3">
                  <Thumb />
                  <div className="flex min-w-0 flex-col">
                    <Link
                      href={links.editHref(row.id)}
                      scroll={false}
                      className="truncate text-body font-medium text-text hover:text-brand-700 hover:underline"
                    >
                      {row.name}
                    </Link>
                    {row.brand ? (
                      <span className="truncate text-small text-text-secondary">{row.brand}</span>
                    ) : null}
                  </div>
                </div>
              </td>
              <td className="px-3 py-2">
                <div className="flex flex-col">
                  <span className="font-mono text-small whitespace-nowrap text-text">
                    {row.firstSku ?? "No SKU"}
                  </span>
                  {variantsLine(row) ? (
                    <span className="text-small text-text-secondary">{variantsLine(row)}</span>
                  ) : null}
                </div>
              </td>
              <td className="hidden px-3 py-2 text-body text-text-secondary xl:group-data-no-price-columns/prices:table-cell">
                {row.categoryName ?? "No category"}
              </td>
              <td className="px-3 py-2 text-right">
                <StockBadge row={row} />
              </td>
              <td className="px-3 py-2 text-right text-body text-text tabular-nums">
                {price(row)}
              </td>
              <PriceColumnCells ranges={ranges[row.id] ?? {}} />
              <td className="px-3 py-2">
                <StatusBadge status={row.status} />
              </td>
              <td className="py-2 pr-3 text-right">
                <RowActions
                  slug={links.slug}
                  productId={row.id}
                  name={row.name}
                  editHref={links.editHref(row.id)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul className="divide-y divide-border border-t border-border lg:hidden">
        {rows.map((row) => (
          <li key={row.id} className="flex gap-3 py-4 pr-2 pl-1 has-checked:bg-brand-50">
            <SelectProduct id={row.id} name={row.name} />
            <Thumb />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <Link
                  href={links.editHref(row.id)}
                  scroll={false}
                  className="text-body font-medium text-text hover:text-brand-700 hover:underline"
                >
                  {row.name}
                </Link>
                <span className="text-body whitespace-nowrap text-text tabular-nums">
                  <RetailLabel />
                  {price(row)}
                </span>
              </div>
              <span className="truncate text-small text-text-secondary">
                <span className="font-mono">{row.firstSku ?? "No SKU"}</span>
                {[variantsLine(row), row.categoryName ?? "No category"]
                  .filter(Boolean)
                  .map((part) => ` · ${part}`)
                  .join("")}
              </span>
              <PriceColumnLines ranges={ranges[row.id] ?? {}} />
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <StatusBadge status={row.status} />
                {row.stockState === "untracked" ? (
                  <span className="text-small text-text-secondary">Stock not tracked</span>
                ) : (
                  <Badge tone={stockTones[row.stockState]} className="tabular-nums">
                    {stockLabels[row.stockState]} · {count.format(row.stockTotal ?? 0)}
                  </Badge>
                )}
              </div>
            </div>
            <RowActions
              slug={links.slug}
              productId={row.id}
              name={row.name}
              editHref={links.editHref(row.id)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function Pagination({ query, total }: { query: ProductListQuery; total: number }) {
  const pages = Math.max(1, Math.ceil(total / query.perPage));
  return (
    <div className="flex flex-col gap-3 border-t border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <PageSizeSelect query={query} />
      <div className="flex items-center gap-2">
        <span className="text-body text-text-secondary tabular-nums">
          Page {count.format(Math.min(query.page, pages))} of {count.format(pages)}
        </span>
        {query.page > 1 ? <PageLink query={query} direction="previous" /> : null}
        {query.page < pages ? <PageLink query={query} direction="next" /> : null}
      </div>
    </div>
  );
}

async function Products({
  params,
  searchParams,
}: {
  params: PageProps<"/w/[business]/products">["params"];
  searchParams: PageProps<"/w/[business]/products">["searchParams"];
}) {
  const { business: slug } = await params;
  const { user, business } = await loadWorkspace(slug);
  const listParams = await searchParams;
  const query = parseProductListQuery(listParams);
  const panel = productPanelParam(listParams);
  const [totals, list, categories, allLists] = await Promise.all([
    productTotals(business.id, user.id),
    listProducts(business.id, user.id, query),
    listCategoryOptions(business.id, user.id),
    listPriceLists(business.id, user.id),
  ]);
  const priceLists = allLists.filter((item) => !item.isRetail);
  const ranges = await priceRanges(
    business.id,
    user.id,
    list.rows.map((row) => row.id),
    priceLists,
  );
  const base = `/w/${business.slug}/products`;
  const listHref = `${base}${productListSearch(query)}`;
  const withParam = (name: string, value: string) =>
    `${listHref}${listHref.includes("?") ? "&" : "?"}${name}=${encodeURIComponent(value)}`;
  const links: RowLinks = { slug: business.slug, editHref: (id) => withParam("edit", id) };
  const addProduct = (
    <Link href={withParam("new", "1")} scroll={false} className={buttonClasses()}>
      <Plus aria-hidden strokeWidth={1.5} />
      Add product
    </Link>
  );
  const filtered = Boolean(
    query.search || query.category || query.status || query.stock || query.priceList,
  );
  const exportFilters = Object.fromEntries(
    new URLSearchParams(productListSearch({ ...query, page: 1, perPage: 25 })),
  );
  const first = (query.page - 1) * query.perPage + 1;
  const last = first + list.rows.length - 1;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold text-text">Products</h1>
          <p className="text-body text-text-secondary">
            Your catalogue with SKUs, stock and Retail prices.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
          <Link href={`${base}/categories`} className={buttonClasses({ variant: "secondary" })}>
            <Tags aria-hidden strokeWidth={1.5} />
            Categories
          </Link>
          {totals.products > 0 ? (
            <Link href={`${base}/import`} className={buttonClasses({ variant: "secondary" })}>
              <Upload aria-hidden strokeWidth={1.5} />
              Import
            </Link>
          ) : null}
          {totals.products > 0 ? (
            <ExportMenu
              slug={business.slug}
              filters={exportFilters}
              filtered={filtered}
              timeZone={business.timeZone}
            />
          ) : null}
          {totals.products > 0 ? addProduct : null}
        </div>
      </div>

      {panel.edit ? (
        <Suspense key={panel.edit} fallback={<ProductPanelLoading closeHref={listHref} />}>
          <EditPanel
            businessId={business.id}
            userId={user.id}
            slug={business.slug}
            productId={panel.edit}
            categories={categories}
            priceLists={priceLists}
            closeHref={listHref}
          />
        </Suspense>
      ) : panel.isNew ? (
        <ProductPanel
          key="new"
          slug={business.slug}
          product={null}
          enteredPrices={{}}
          categories={categories}
          priceLists={priceLists}
          closeHref={listHref}
        />
      ) : null}

      {totals.products === 0 ? (
        <Card>
          <EmptyState
            icon={Package}
            title="No products yet"
            description="Import your catalogue from Excel or CSV, or add products one by one."
            action={
              <div className="flex flex-col gap-3 sm:flex-row">
                <Link href={`${base}/import`} className={buttonClasses({ variant: "secondary" })}>
                  <Upload aria-hidden strokeWidth={1.5} />
                  Import products
                </Link>
                {addProduct}
              </div>
            }
          />
        </Card>
      ) : (
        <ProductListState>
          <PriceColumns
            storeKey={`${business.id}:${user.id}`}
            lists={priceLists.map((item) => ({ id: item.id, name: item.name }))}
          >
            <ul
              aria-label="Totals"
              className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5"
            >
              <li>
                <StatCard icon={Package} label="Products" value={count.format(totals.products)} />
              </li>
              <li>
                <StatCard icon={Eye} label="Active" value={count.format(totals.active)} />
              </li>
              <li>
                <StatCard icon={EyeOff} label="Hidden" value={count.format(totals.hidden)} />
              </li>
              <li>
                <StatCard
                  icon={TriangleAlert}
                  label="Low stock"
                  value={count.format(totals.low)}
                  tone="warning"
                />
              </li>
              <li className="col-span-2 lg:col-span-1">
                <StatCard
                  icon={PackageX}
                  label="Out of stock"
                  value={count.format(totals.out)}
                  tone="danger"
                />
              </li>
            </ul>

            <ProductFilters
              query={query}
              categories={categories}
              priceLists={priceLists.map((item) => ({ id: item.id, name: item.name }))}
            />

            <ProductListBody>
              <Card className="overflow-hidden">
                {list.rows.length === 0 ? (
                  <EmptyState
                    icon={Package}
                    title={filtered ? "No products match" : "No products on this page"}
                    description={
                      filtered
                        ? "Try another search or clear the filters."
                        : "Go back to the first page to see your products."
                    }
                    action={
                      <Link href={base} className={buttonClasses({ variant: "secondary" })}>
                        {filtered ? "Clear filters" : "Go to first page"}
                      </Link>
                    }
                  />
                ) : (
                  <BulkSelection
                    key={listHref}
                    pageIds={list.rows.map((row) => row.id)}
                    total={list.total}
                  >
                    <div className="flex items-center gap-1 px-1 py-2 sm:px-5 sm:py-4">
                      <div className="lg:hidden">
                        <SelectPage label="Select all products on this page" />
                      </div>
                      <p className="text-body text-text-secondary tabular-nums">
                        Showing {count.format(first)}–{count.format(last)} of{" "}
                        {count.format(list.total)} {list.total === 1 ? "product" : "products"}
                      </p>
                      <div className="ml-auto">
                        <PriceColumnsMenu />
                      </div>
                    </div>
                    <BulkBar
                      slug={business.slug}
                      filters={exportFilters}
                      categories={categories}
                      priceLists={priceLists.map((item) => ({ id: item.id, name: item.name }))}
                    />
                    <PriceColumnsArea>
                      <ProductTable rows={list.rows} links={links} ranges={ranges} />
                    </PriceColumnsArea>
                    <Pagination query={query} total={list.total} />
                  </BulkSelection>
                )}
              </Card>
            </ProductListBody>
          </PriceColumns>
        </ProductListState>
      )}
    </div>
  );
}

/** Each product's lowest and highest price per price list, worked out by resolvePrices. */
async function priceRanges(
  businessId: string,
  userId: string,
  productIds: string[],
  lists: PriceListRow[],
): Promise<Record<string, Record<string, PriceRange>>> {
  if (lists.length === 0 || productIds.length === 0) return {};
  const variants = await variantRetailPrices(businessId, userId, productIds);
  const entered = await enteredPricesFor(
    businessId,
    userId,
    variants.map((variant) => variant.variantId),
  );
  const ranges: Record<string, Record<string, PriceRange>> = {};
  for (const list of lists) {
    const own = new Map<string, number>();
    for (const [variantId, prices] of entered) {
      if (prices[list.id] !== undefined) own.set(variantId, prices[list.id]!);
    }
    const resolved = resolvePrices(
      list,
      variants.map((variant) => ({ id: variant.variantId, retailPrice: variant.retailPrice })),
      own,
    );
    for (const variant of variants) {
      const price = resolved.get(variant.variantId)!.price;
      const byList = (ranges[variant.productId] ??= {});
      const range = byList[list.id];
      byList[list.id] = range
        ? { min: Math.min(range.min, price), max: Math.max(range.max, price) }
        : { min: price, max: price };
    }
  }
  return ranges;
}

async function EditPanel({
  businessId,
  userId,
  productId,
  ...props
}: {
  businessId: string;
  userId: string;
  slug: string;
  productId: string;
  categories: CategoryOption[];
  priceLists: PriceListRow[];
  closeHref: string;
}) {
  const product = await getProductForEdit(businessId, userId, productId);
  if (!product) return <ProductPanelMissing closeHref={props.closeHref} />;
  const entered = await enteredPricesFor(
    businessId,
    userId,
    product.variants.map((variant) => variant.id),
  );
  return (
    <ProductPanel
      key={product.id}
      product={product}
      enteredPrices={Object.fromEntries(entered)}
      {...props}
    />
  );
}

function ProductsSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading products"
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton
            key={index}
            className={index === 4 ? "col-span-2 h-24 rounded-lg lg:col-span-1" : "h-24 rounded-lg"}
          />
        ))}
      </div>
      <Skeleton className="h-10 w-full" />
      <div className="flex flex-col gap-px overflow-hidden rounded-lg border border-border bg-surface">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="flex h-16 items-center gap-3 px-5">
            <Skeleton className="size-12 rounded-md" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-4 w-24 max-sm:hidden" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function ProductsPage(props: PageProps<"/w/[business]/products">) {
  return (
    <Suspense fallback={<ProductsSkeleton />}>
      <Products params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
