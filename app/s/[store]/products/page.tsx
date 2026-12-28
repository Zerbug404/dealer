import { ChevronLeft, ChevronRight, PackageSearch, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { storePath } from "@/lib/store-path";
import {
  isFiltered,
  parseStoreProductQuery,
  storePageSize,
  storeProductSearch,
  storeSortLabels,
  storeSorts,
  type StoreProductQuery,
} from "@/modules/storefront/rules";
import { loadStoreBuyer } from "@/modules/storefront/buyer";
import { loadStore, loadStoreProducts, type StoreProductsPage } from "@/modules/storefront/queries";
import { TradePricesLink } from "../trade-prices-link";
import { Button, buttonClasses } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { EmptyState } from "@/ui/empty-state";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Skeleton } from "@/ui/skeleton";
import { eagerCards, ProductCard } from "../product-card";
import { FilterPanel, ProductsForm, SubmitOnChangeSelect } from "./product-filters";

export const metadata: Metadata = { title: "Products" };

function pageTitle(query: StoreProductQuery, page: StoreProductsPage): string {
  if (query.search) return `Results for “${query.search}”`;
  const category = page.categories.find((item) => item.slug === query.category);
  return category?.name ?? "All products";
}

function activeFilters(query: StoreProductQuery): number {
  return [
    query.category,
    query.brand,
    query.minPrice !== null || query.maxPrice !== null,
    query.inStock,
  ].filter(Boolean).length;
}

function Filters({ query, page }: { query: StoreProductQuery; page: StoreProductsPage }) {
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
      {page.categories.length > 0 ? (
        <Field id="store-category" label="Category">
          <SubmitOnChangeSelect name="category" defaultValue={query.category ?? ""}>
            <option value="">All categories</option>
            {page.categories.map((category) => (
              <option key={category.slug} value={category.slug}>
                {category.name}
              </option>
            ))}
          </SubmitOnChangeSelect>
        </Field>
      ) : null}
      {page.brands.length > 0 ? (
        <Field id="store-brand" label="Brand">
          <SubmitOnChangeSelect name="brand" defaultValue={query.brand ?? ""}>
            <option value="">All brands</option>
            {page.brands.map((brand) => (
              <option key={brand} value={brand}>
                {brand}
              </option>
            ))}
          </SubmitOnChangeSelect>
        </Field>
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-body font-medium text-text">Price (Rs)</legend>
        <div className="grid grid-cols-2 gap-3">
          <label className="flex flex-col gap-1 text-small text-text-secondary">
            Min
            <Input
              name="min"
              inputMode="numeric"
              pattern="[0-9]*"
              aria-label="Lowest price in rupees"
              defaultValue={query.minPrice === null ? "" : String(query.minPrice / 100)}
            />
          </label>
          <label className="flex flex-col gap-1 text-small text-text-secondary">
            Max
            <Input
              name="max"
              inputMode="numeric"
              pattern="[0-9]*"
              aria-label="Highest price in rupees"
              defaultValue={query.maxPrice === null ? "" : String(query.maxPrice / 100)}
            />
          </label>
        </div>
      </fieldset>
      <Checkbox
        id="store-in-stock"
        name="stock"
        value="in"
        label="In stock only"
        defaultChecked={query.inStock}
        className="py-0"
      />
      <Button type="submit" variant="secondary">
        Apply filters
      </Button>
    </div>
  );
}

function Pagination({
  base,
  query,
  total,
}: {
  base: string;
  query: StoreProductQuery;
  total: number;
}) {
  const pages = Math.max(1, Math.ceil(total / storePageSize));
  if (pages <= 1) return null;
  const link = (page: number) => `${base}${storeProductSearch({ ...query, page })}`;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3">
      <p className="text-body text-text-secondary tabular-nums">
        Page {query.page.toLocaleString("en-US")} of {pages.toLocaleString("en-US")}
      </p>
      <div className="flex gap-2">
        {query.page > 1 ? (
          <Link href={link(query.page - 1)} className={buttonClasses({ variant: "secondary" })}>
            <ChevronLeft aria-hidden strokeWidth={1.5} />
            Previous
          </Link>
        ) : null}
        {query.page < pages ? (
          <Link href={link(query.page + 1)} className={buttonClasses({ variant: "secondary" })}>
            Next
            <ChevronRight aria-hidden strokeWidth={1.5} />
          </Link>
        ) : null}
      </div>
    </nav>
  );
}

async function StoreProducts({
  params,
  searchParams,
}: {
  params: PageProps<"/s/[store]/products">["params"];
  searchParams: PageProps<"/s/[store]/products">["searchParams"];
}) {
  const { store: slug } = await params;
  const query = parseStoreProductQuery(await searchParams);
  const store = await loadStore(slug);
  if (!store) return null;
  const buyer = await loadStoreBuyer(store.slug, store.id);
  const page = await loadStoreProducts(slug, query, buyer);
  if (!page) return null;
  const base = storePath(slug, "/products");
  const filtered = isFiltered(query);
  const first = (query.page - 1) * storePageSize + 1;

  if (!filtered && query.page === 1 && page.total === 0) {
    return (
      <section className="flex flex-col gap-4" aria-labelledby="store-products-title">
        <h2 id="store-products-title" className="text-title-sm font-semibold text-text">
          All products
        </h2>
        <div className="rounded-lg border border-border bg-surface">
          <EmptyState
            icon={PackageSearch}
            title="No products yet"
            description="This store has not added products yet."
          />
        </div>
      </section>
    );
  }
  const last = first + page.rows.length - 1;

  return (
    <ProductsForm
      action={base}
      applied={storeProductSearch({ ...query, page: 1 })}
      defaults={{ sort: "featured" }}
      className="flex flex-col gap-4 lg:gap-6"
    >
      <div className="flex gap-2" role="search">
        <Input
          type="search"
          name="q"
          aria-label="Search products"
          placeholder="Search by name, brand or SKU"
          defaultValue={query.search}
          className="flex-1"
        />
        <Button type="submit" aria-label="Search" className="w-touch px-0 sm:w-10">
          <Search aria-hidden strokeWidth={1.5} />
        </Button>
      </div>
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <aside className="flex flex-col gap-3 lg:w-sidebar lg:shrink-0" aria-label="Filters">
          <FilterPanel activeCount={activeFilters(query)}>
            <Filters query={query} page={page} />
          </FilterPanel>
          {filtered && page.rows.length > 0 ? (
            <Link
              href={base}
              className="inline-flex min-h-touch items-center self-start text-body font-medium text-accent hover:underline"
            >
              Clear filters
            </Link>
          ) : null}
        </aside>
        <section
          className="flex min-w-0 flex-1 flex-col gap-4"
          aria-labelledby="store-products-title"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 id="store-products-title" className="text-title-sm font-semibold text-text">
                {pageTitle(query, page)}
              </h2>
              <p className="text-body text-text-secondary tabular-nums">
                {page.total === 0
                  ? "No products"
                  : `Showing ${first.toLocaleString("en-US")}–${last.toLocaleString("en-US")} of ${page.total.toLocaleString("en-US")}`}
              </p>
              {store.offersTrade && !buyer ? <TradePricesLink slug={store.slug} /> : null}
            </div>
            <label className="flex items-center gap-2 text-body text-text-secondary">
              Sort
              <SubmitOnChangeSelect name="sort" defaultValue={query.sort} className="w-52">
                {storeSorts.map((sort) => (
                  <option key={sort} value={sort}>
                    {sort === "featured" && query.search ? "Best match" : storeSortLabels[sort]}
                  </option>
                ))}
              </SubmitOnChangeSelect>
            </label>
          </div>
          {page.rows.length > 0 ? (
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
              {page.rows.map((product, index) => (
                <li key={product.id} className="flex">
                  <ProductCard
                    product={product}
                    href={`${base}/${product.id}`}
                    eager={index < eagerCards}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <div className="rounded-lg border border-border bg-surface">
              <EmptyState
                icon={PackageSearch}
                title="No products match"
                description="Try another search or fewer filters."
                action={
                  <Link href={base} className={buttonClasses({ variant: "secondary" })}>
                    Clear filters
                  </Link>
                }
              />
            </div>
          )}
          <Pagination base={base} query={query} total={page.total} />
        </section>
      </div>
    </ProductsForm>
  );
}

function ProductsSkeleton() {
  return (
    <div
      className="flex flex-col gap-4 lg:gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading products"
    >
      <div className="flex gap-2">
        <Skeleton className="h-touch flex-1 rounded-md sm:h-10" />
        <Skeleton className="size-touch rounded-md sm:size-10" />
      </div>
      <div className="flex flex-col gap-6 lg:flex-row">
        <Skeleton className="h-touch w-full rounded-md lg:h-96 lg:w-sidebar lg:rounded-lg" />
        <div className="flex flex-1 flex-col gap-4">
          <Skeleton className="h-6 w-40" />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => (
              <Skeleton key={index} className="aspect-square w-full rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function StoreProductsPage({
  params,
  searchParams,
}: PageProps<"/s/[store]/products">) {
  return (
    <Suspense fallback={<ProductsSkeleton />}>
      <StoreProducts params={params} searchParams={searchParams} />
    </Suspense>
  );
}
