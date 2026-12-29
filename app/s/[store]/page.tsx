import { PackageSearch } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { storePath } from "@/lib/store-path";
import { visibleBanners, type HomeSectionKind } from "@/modules/accounts/settings";
import type { StoreCategoryTile } from "@/modules/catalog/store";
import { loadStoreBuyer } from "@/modules/storefront/buyer";
import { hasCategoryColumn, storeProductSearch } from "@/modules/storefront/rules";
import { loadStore, loadStoreHome, type StoreCard } from "@/modules/storefront/queries";
import { cn } from "@/lib/cn";
import { EmptyState } from "@/ui/empty-state";
import { Skeleton } from "@/ui/skeleton";
import { CategoryColumn } from "./category-nav";
import { CategoryTiles, CategoryTilesSkeleton } from "./category-tiles";
import { eagerCards, ProductCard, productGrid } from "./product-card";
import { StoreBanners } from "./store-banners";

function Section({
  id,
  title,
  more,
  children,
}: {
  id: string;
  title: string;
  more?: { href: string; label: string };
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby={id}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="text-title-sm font-semibold text-text">
          {title}
        </h2>
        {more ? (
          <Link
            href={more.href}
            className="inline-flex min-h-touch items-center text-body-lg font-medium text-accent hover:underline sm:text-body"
          >
            {more.label}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/**
 * Full rows at every width: six products in two or three columns, eight in four, and ten
 * in the five columns of a wide screen without a category column.
 */
function gridItem(index: number, column: boolean): string {
  if (index < 6) return "grid";
  if (index < 8) return column ? "hidden md:grid lg:hidden xl:grid" : "hidden md:grid";
  return column ? "hidden" : "hidden xl:grid";
}

function ProductGrid({
  slug,
  products,
  first,
  column,
}: {
  slug: string;
  products: StoreCard[];
  first: boolean;
  /** The category column takes part of the width on computers. */
  column: boolean;
}) {
  return (
    <ul
      className={cn(
        productGrid,
        "xs:grid-cols-2 sm:grid-cols-3 md:grid-cols-4",
        column ? "lg:grid-cols-3 xl:grid-cols-4" : "xl:grid-cols-5",
      )}
    >
      {products.map((product, index) => (
        <li key={product.id} className={gridItem(index, column)}>
          <ProductCard
            product={product}
            href={storePath(slug, `/products/${product.id}`)}
            eager={first && index < eagerCards}
          />
        </li>
      ))}
    </ul>
  );
}

function HomeSection({
  kind,
  slug,
  categories,
  featured,
  newArrivals,
  first,
  column,
}: {
  kind: HomeSectionKind;
  slug: string;
  categories: StoreCategoryTile[];
  featured: StoreCard[];
  newArrivals: StoreCard[];
  /** The first products on a page without banners, so their photos are the first thing seen. */
  first: boolean;
  column: boolean;
}) {
  switch (kind) {
    case "categories":
      return categories.length > 0 ? (
        // Computers list them in the column instead.
        <section aria-label="Categories" className={column ? "lg:hidden" : undefined}>
          <CategoryTiles slug={slug} tiles={categories} />
        </section>
      ) : null;
    case "featured":
      return featured.length > 0 ? (
        <Section id="home-featured" title="Featured">
          <ProductGrid slug={slug} products={featured} first={first} column={column} />
        </Section>
      ) : null;
    case "new_arrivals":
      return newArrivals.length > 0 ? (
        <Section
          id="home-new"
          title="New arrivals"
          more={{
            href: storePath(slug, `/products${storeProductSearch({ sort: "newest" })}`),
            label: "See all",
          }}
        >
          <ProductGrid slug={slug} products={newArrivals} first={first} column={column} />
        </Section>
      ) : null;
  }
}

async function StoreHome({ params }: { params: PageProps<"/s/[store]">["params"] }) {
  const { store: rawSlug } = await params;
  const store = await loadStore(rawSlug);
  if (!store) return null;
  const slug = store.slug;
  const sections = store.storefront.sections.filter((section) => section.enabled);
  const buyer = await loadStoreBuyer(slug, store.id);
  const home = await loadStoreHome(
    slug,
    sections.map((section) => section.kind),
    buyer,
  );
  if (!home) return null;
  const shown = sections.filter((section) =>
    section.kind === "categories"
      ? store.categories.length > 0
      : section.kind === "featured"
        ? home.featured.length > 0
        : home.newArrivals.length > 0,
  );

  // A store that turned Categories off on its home page gets no column there either.
  const column =
    hasCategoryColumn(store.categories.length) && shown.some(({ kind }) => kind === "categories");
  // On phones a store with many categories starts with them, above its banners, unless the
  // owner moved them down.
  const categoriesFirst = column && shown[0]?.kind === "categories";
  const banners = visibleBanners(store.id, store.storefront.banners);
  const firstProducts =
    banners.length === 0 ? shown.find((section) => section.kind !== "categories")?.kind : undefined;

  const section = (kind: HomeSectionKind) => (
    <HomeSection
      key={kind}
      kind={kind}
      slug={slug}
      first={kind === firstProducts}
      categories={store.categories}
      column={column}
      {...home}
    />
  );

  const content = (
    <div className="flex min-w-0 flex-1 flex-col gap-5 lg:gap-6">
      {store.storefront.announcement ? (
        <p className="rounded-lg bg-accent-tint px-3 py-2 text-small font-medium text-accent-strong sm:px-4 sm:py-2.5 sm:text-body">
          {store.storefront.announcement}
        </p>
      ) : null}
      {categoriesFirst ? section("categories") : null}
      {banners.length > 0 ? <StoreBanners slides={banners} /> : null}
      {shown.length > 0 ? (
        shown
          .filter(({ kind }) => !(categoriesFirst && kind === "categories"))
          .map(({ kind }) => section(kind))
      ) : store.productCount > 0 ? (
        <Section
          id="home-products"
          title="Products"
          more={{ href: storePath(slug, "/products"), label: "See all" }}
        >
          <p className="text-body-lg text-text-secondary sm:text-body">
            Browse everything this store sells.
          </p>
        </Section>
      ) : (
        <div className="rounded-lg border border-border bg-surface">
          <EmptyState
            icon={PackageSearch}
            title="No products yet"
            description="This store has not added products yet."
          />
        </div>
      )}
    </div>
  );
  if (!column) return content;
  return (
    <div className="flex items-start gap-6">
      <div className="hidden w-sidebar shrink-0 lg:sticky lg:top-22 lg:block lg:max-h-store-column lg:overflow-y-auto">
        <CategoryColumn
          slug={slug}
          categories={store.categories}
          productCount={store.productCount}
        />
      </div>
      {content}
    </div>
  );
}

function HomeSkeleton() {
  return (
    <div className="flex flex-col gap-5" role="status" aria-busy="true" aria-label="Loading store">
      <CategoryTilesSkeleton />
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-40" />
        <div className="grid gap-3 xs:grid-cols-2 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="aspect-square w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function StorePage({ params }: PageProps<"/s/[store]">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <StoreHome params={params} />
    </Suspense>
  );
}
