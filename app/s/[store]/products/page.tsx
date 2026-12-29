import { ChevronLeft, ChevronRight, PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { storePath } from "@/lib/store-path";
import {
  hasCategoryColumn,
  isFiltered,
  parseStoreProductQuery,
  storePageSize,
  storeProductSearch,
  storeSortLabels,
  storeSorts,
  type StoreProductQuery,
} from "@/modules/storefront/rules";
import { loadPricingOffer, loadStoreBuyer } from "@/modules/storefront/buyer";
import {
  loadStore,
  loadStoreProducts,
  type StoreProductsPage,
  type StoreSummary,
} from "@/modules/storefront/queries";
import { cn } from "@/lib/cn";
import { PricingRow } from "../pricing-row";
import { Button, buttonClasses } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { EmptyState } from "@/ui/empty-state";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Skeleton } from "@/ui/skeleton";
import { CategoryChips, CategoryColumn } from "../category-nav";
import { eagerCards, ProductCard, productGrid } from "../product-card";
import { FilterButton, FilterPanel, ProductsForm, SubmitOnChangeSelect } from "./product-filters";
import styles from "./products.module.css";

export const metadata: Metadata = { title: "Products" };

function pageTitle(query: StoreProductQuery, { categories }: StoreSummary): string {
  if (query.search) return `Results for “${query.search}”`;
  const category = categories.find((item) => item.slug === query.category);
  return category?.name ?? "All products";
}

/** Filters in use. The open category is not one: the category list shows it. */
function activeFilters(query: StoreProductQuery): number {
  return [query.brand, query.minPrice !== null || query.maxPrice !== null, query.inStock].filter(
    Boolean,
  ).length;
}

function Filters({ query, page }: { query: StoreProductQuery; page: StoreProductsPage }) {
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4">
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
        <div className="grid gap-3 xs:grid-cols-2">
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
  const pageButton = buttonClasses({ variant: "secondary", className: "min-h-touch" });
  const link = (page: number) => `${base}${storeProductSearch({ ...query, page })}`;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3">
      <p className="text-body text-text-secondary tabular-nums">
        Page {query.page.toLocaleString("en-US")} of {pages.toLocaleString("en-US")}
      </p>
      <div className="flex gap-2">
        {query.page > 1 ? (
          <Link href={link(query.page - 1)} className={pageButton}>
            <ChevronLeft aria-hidden strokeWidth={1.5} />
            Previous
          </Link>
        ) : null}
        {query.page < pages ? (
          <Link href={link(query.page + 1)} className={pageButton}>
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
  const offer = await loadPricingOffer(store);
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

  const { categories } = store;
  const column = hasCategoryColumn(categories.length);
  const currentCategory = query.search && !query.category ? undefined : query.category;
  const filters = activeFilters(query);
  // The search and the category stay: the page shows both, and each has its own way out.
  const { search, category, sort } = query;
  const withoutFilters = `${base}${storeProductSearch({ search, category, sort })}`;

  return (
    <div className="flex flex-col gap-3 lg:gap-4">
      <CategoryChips
        slug={store.slug}
        categories={categories}
        current={currentCategory}
        className={column ? "lg:hidden" : undefined}
      />
      <ProductsForm
        action={base}
        applied={storeProductSearch({ ...query, page: 1 })}
        defaults={{ sort: "featured" }}
        className={cn(styles.layout, "flex flex-col gap-3 lg:gap-x-6 lg:gap-y-4")}
      >
        <input type="hidden" name="q" defaultValue={query.search} />
        <input type="hidden" name="category" defaultValue={query.category ?? ""} />
        {/* On phones the category row already names the page; a search needs its own title. */}
        <div
          className={cn(
            styles.title,
            "flex flex-col gap-x-3 lg:flex-row lg:flex-wrap lg:items-baseline",
            query.search ? null : "sr-only lg:not-sr-only",
          )}
        >
          <h2
            id="store-products-title"
            className="min-w-0 text-title-sm font-semibold break-words text-text"
          >
            {pageTitle(query, store)}
          </h2>
          <p className="text-body text-text-secondary tabular-nums">
            {page.total === 0
              ? "No products"
              : `Showing ${first.toLocaleString("en-US")}–${last.toLocaleString("en-US")} of ${page.total.toLocaleString("en-US")}`}
          </p>
        </div>
        <div className={cn(styles.tools, "flex flex-wrap gap-2")}>
          <FilterButton activeCount={filters} />
          <SubmitOnChangeSelect
            name="sort"
            size="lg"
            aria-label="Sort"
            defaultValue={query.sort}
            className="grow basis-40 lg:w-52"
          >
            {storeSorts.map((sort) => (
              <option key={sort} value={sort}>
                {sort === "featured" && query.search ? "Best match" : storeSortLabels[sort]}
              </option>
            ))}
          </SubmitOnChangeSelect>
        </div>
        <aside
          className={cn(
            styles.side,
            "flex flex-col gap-3 lg:sticky lg:top-22 lg:max-h-store-column lg:self-start lg:overflow-y-auto",
          )}
          aria-label={column ? "Categories and filters" : "Filters"}
        >
          {column ? (
            <CategoryColumn
              slug={store.slug}
              categories={categories}
              current={currentCategory}
              productCount={store.productCount}
            />
          ) : null}
          <FilterPanel>
            <Filters query={query} page={page} />
          </FilterPanel>
          {filters > 0 && page.rows.length > 0 ? (
            <Link
              href={withoutFilters}
              className="inline-flex min-h-touch items-center self-start text-body font-medium text-accent hover:underline"
            >
              Clear filters
            </Link>
          ) : null}
        </aside>
        <section
          className={cn(styles.list, "flex min-w-0 flex-col gap-3 lg:gap-4")}
          aria-labelledby="store-products-title"
        >
          <PricingRow slug={store.slug} offer={offer} />
          {page.rows.length > 0 ? (
            <ul
              className={cn(
                productGrid,
                "xs:grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4",
              )}
            >
              {page.rows.map((product, index) => (
                <li key={product.id} className="grid">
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
                  <Link
                    href={filters > 0 ? withoutFilters : base}
                    className={buttonClasses({ variant: "secondary", className: "min-h-touch" })}
                  >
                    {filters > 0 ? "Clear filters" : "See all products"}
                  </Link>
                }
              />
            </div>
          )}
          <Pagination base={base} query={query} total={page.total} />
        </section>
      </ProductsForm>
    </div>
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
      <div className="flex flex-col gap-6 lg:flex-row">
        <Skeleton className="h-touch w-full rounded-md lg:h-96 lg:w-sidebar lg:rounded-lg" />
        <div className="flex flex-1 flex-col gap-4">
          <Skeleton className="h-6 w-40" />
          <div className="grid gap-3 xs:grid-cols-2 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4">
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
