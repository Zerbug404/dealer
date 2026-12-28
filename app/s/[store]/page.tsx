import { PackageSearch } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { storePath } from "@/lib/store-path";
import { visibleBanners, type HomeSectionKind } from "@/modules/accounts/settings";
import type { StoreCategoryTile } from "@/modules/catalog/store";
import { loadStoreBuyer } from "@/modules/storefront/buyer";
import { storeProductSearch } from "@/modules/storefront/rules";
import { loadStore, loadStoreHome, type StoreCard } from "@/modules/storefront/queries";
import { EmptyState } from "@/ui/empty-state";
import { Skeleton } from "@/ui/skeleton";
import { CategoryTiles, CategoryTilesSkeleton } from "./category-tiles";
import { eagerCards, ProductCard } from "./product-card";
import { TradePricesLink } from "./trade-prices-link";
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
    <section className="flex flex-col gap-4" aria-labelledby={id}>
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

function ProductGrid({
  slug,
  products,
  first,
}: {
  slug: string;
  products: StoreCard[];
  first: boolean;
}) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-6">
      {products.map((product, index) => (
        <li key={product.id} className="flex">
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

/** Home tiles: up to 12, with a link to all when there are more. */
const homeTileLimit = 12;

function HomeSection({
  kind,
  slug,
  categories,
  featured,
  newArrivals,
  first,
}: {
  kind: HomeSectionKind;
  slug: string;
  categories: StoreCategoryTile[];
  featured: StoreCard[];
  newArrivals: StoreCard[];
  /** The first products on a page without banners, so their photos are the first thing seen. */
  first: boolean;
}) {
  switch (kind) {
    case "categories":
      return categories.length > 0 ? (
        <Section
          id="home-categories"
          title="Categories"
          more={
            categories.length > homeTileLimit
              ? { href: storePath(slug, "/categories"), label: "All categories" }
              : undefined
          }
        >
          <CategoryTiles slug={slug} tiles={categories.slice(0, homeTileLimit)} />
        </Section>
      ) : null;
    case "featured":
      return featured.length > 0 ? (
        <Section id="home-featured" title="Featured">
          <ProductGrid slug={slug} products={featured} first={first} />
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
          <ProductGrid slug={slug} products={newArrivals} first={first} />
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
      ? home.categories.length > 0
      : section.kind === "featured"
        ? home.featured.length > 0
        : home.newArrivals.length > 0,
  );

  const banners = visibleBanners(store.id, store.storefront.banners);
  const firstProducts =
    banners.length === 0 ? shown.find((section) => section.kind !== "categories")?.kind : undefined;

  return (
    <div className="flex flex-col gap-8 lg:gap-10">
      {store.storefront.announcement ? (
        <p className="rounded-lg bg-accent-tint px-4 py-3 text-body-lg font-medium text-accent-strong sm:text-body">
          {store.storefront.announcement}
        </p>
      ) : null}
      {store.offersTrade && !buyer ? <TradePricesLink slug={slug} /> : null}
      {banners.length > 0 ? <StoreBanners slides={banners} /> : null}
      {shown.length > 0 ? (
        shown.map((section) => (
          <HomeSection
            key={section.kind}
            kind={section.kind}
            slug={slug}
            first={section.kind === firstProducts}
            {...home}
          />
        ))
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
}

function HomeSkeleton() {
  return (
    <div className="flex flex-col gap-8" role="status" aria-busy="true" aria-label="Loading store">
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-40" />
        <CategoryTilesSkeleton />
      </div>
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-40" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-6">
          {Array.from({ length: 6 }, (_, index) => (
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
