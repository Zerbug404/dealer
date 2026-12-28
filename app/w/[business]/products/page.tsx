import {
  Eye,
  EyeOff,
  Package,
  PackageX,
  Plus,
  Tags,
  TriangleAlert,
  Upload,
  type LucideIcon,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { productImageUrl } from "@/lib/storage";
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
import { Page, PageHeader, PageSkeleton } from "@/ui/page";
import { Skeleton } from "@/ui/skeleton";
import { StatCard, type StatTone } from "@/ui/stat-card";
import { Table, TableBody, TableHead, TableRow, Td, Th } from "@/ui/table";
import { loadSellerWorkspace } from "../workspace";
import {
  PageLink,
  PageSizeSelect,
  ProductFilters,
  ProductListBody,
  ProductListState,
} from "./product-filters";
import { ProductThumb } from "./product-thumb";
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

type Total = { label: string; value: number; icon: LucideIcon; tone?: StatTone };

/** The counts above the list: tiles on wider screens, two short lines on phones. */
function Totals({ items }: { items: Total[] }) {
  return (
    <>
      <ul
        aria-label="Totals"
        className="flex flex-wrap gap-x-4 gap-y-1 text-body text-text-secondary sm:hidden"
      >
        {items.map(({ label, value }) => (
          <li key={label} className="flex gap-1">
            {label}
            <span className="font-semibold text-text tabular-nums">{count.format(value)}</span>
          </li>
        ))}
      </ul>
      <ul
        aria-label="Totals"
        className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
      >
        {items.map(({ label, value, icon, tone }) => (
          <li key={label} className="sm:last:col-span-2 lg:last:col-span-1">
            <StatCard icon={icon} label={label} value={count.format(value)} tone={tone} />
          </li>
        ))}
      </ul>
    </>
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
      <Table caption="Products">
        <TableHead>
          <th scope="col" className="w-16 py-1 pl-3">
            <SelectPage label="Select all products on this page" />
          </th>
          <Th>Product</Th>
          <Th>SKU</Th>
          <Th className="hidden xl:group-data-no-price-columns/prices:table-cell">Category</Th>
          <Th numeric>Stock</Th>
          <Th numeric>Retail</Th>
          <PriceColumnHeaders />
          <Th>Status</Th>
          <th scope="col" className="w-16 py-3 pr-3">
            <span className="sr-only">Actions</span>
          </th>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id} className="has-checked:bg-brand-50">
              <td className="py-2 pl-3">
                <SelectProduct id={row.id} name={row.name} />
              </td>
              <Td>
                <div className="flex items-center gap-3">
                  <ProductThumb src={productImageUrl(row.coverPath)} />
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
              </Td>
              <Td>
                <div className="flex flex-col">
                  <span className="font-mono text-small whitespace-nowrap text-text">
                    {row.firstSku ?? "No SKU"}
                  </span>
                  {variantsLine(row) ? (
                    <span className="text-small text-text-secondary">{variantsLine(row)}</span>
                  ) : null}
                </div>
              </Td>
              <Td className="hidden text-text-secondary xl:group-data-no-price-columns/prices:table-cell">
                {row.categoryName ?? "No category"}
              </Td>
              <Td numeric>
                <StockBadge row={row} />
              </Td>
              <Td numeric>{price(row)}</Td>
              <PriceColumnCells ranges={ranges[row.id] ?? {}} />
              <Td>
                <StatusBadge status={row.status} />
              </Td>
              <td className="py-2 pr-3 text-right">
                <RowActions
                  slug={links.slug}
                  productId={row.id}
                  name={row.name}
                  editHref={links.editHref(row.id)}
                />
              </td>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <ul className="divide-y divide-border border-t border-border lg:hidden">
        {rows.map((row) => (
          <li key={row.id} className="flex gap-3 py-4 pr-2 pl-1 has-checked:bg-brand-50">
            <SelectProduct id={row.id} name={row.name} />
            <ProductThumb src={productImageUrl(row.coverPath)} />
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
  const { user, business } = await loadSellerWorkspace(slug);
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
    <Page>
      <PageHeader
        title="Products"
        description="Your catalogue with SKUs, stock and Retail prices."
        actions={
          <>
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
          </>
        }
      />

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
            <Totals
              items={[
                { label: "Products", value: totals.products, icon: Package },
                { label: "Active", value: totals.active, icon: Eye },
                { label: "Hidden", value: totals.hidden, icon: EyeOff },
                { label: "Low stock", value: totals.low, icon: TriangleAlert, tone: "warning" },
                { label: "Out of stock", value: totals.out, icon: PackageX, tone: "danger" },
              ]}
            />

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
    </Page>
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
  return <ProductPanel key={product.id} product={product} {...props} />;
}

function ProductsSkeleton() {
  return (
    <PageSkeleton label="Loading products" action>
      <Skeleton className="h-11 w-full sm:hidden" />
      <div className="hidden gap-4 sm:grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton
            key={index}
            className={index === 4 ? "col-span-2 h-24 rounded-lg lg:col-span-1" : "h-24 rounded-lg"}
          />
        ))}
      </div>
      <Skeleton className="h-40 w-full sm:h-10" />
      <div className="flex flex-col gap-px overflow-hidden rounded-lg border border-border bg-surface">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="flex h-16 items-center gap-3 px-5">
            <Skeleton className="size-12 rounded-md" />
            <Skeleton className="h-4 flex-1" />
            <Skeleton className="h-4 w-24 max-sm:hidden" />
          </div>
        ))}
      </div>
    </PageSkeleton>
  );
}

export default function ProductsPage(props: PageProps<"/w/[business]/products">) {
  return (
    <Suspense fallback={<ProductsSkeleton />}>
      <Products params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
