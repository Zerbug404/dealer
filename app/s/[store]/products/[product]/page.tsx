import { ChevronLeft, PackageSearch } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { formatMoney } from "@/lib/money";
import { siteOrigin } from "@/lib/site-origin";
import { productImageUrl } from "@/lib/storage";
import {
  minimumOrderLabel,
  packSizeLabel,
  storeProductSearch,
  whatsappShareLink,
} from "@/modules/storefront/rules";
import { loadStoreBuyer } from "@/modules/storefront/buyer";
import {
  loadStore,
  loadStoreProduct,
  loadTradeVariantPrices,
  type StorefrontProduct,
} from "@/modules/storefront/queries";
import { Badge } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { Skeleton } from "@/ui/skeleton";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { ProductGallery } from "./product-gallery";
import { TradePricesLink } from "../../trade-prices-link";
import { VariantPicker } from "./variant-picker";

type Params = PageProps<"/s/[store]/products/[product]">["params"];

/** Retail price only: the lowest, with "From" when variants differ. */
function priceText(product: StorefrontProduct): string {
  const prices = product.variants.map((variant) => variant.retailPrice);
  const lowest = formatMoney(Math.min(...prices));
  return Math.max(...prices) > Math.min(...prices) ? `From ${lowest}` : lowest;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { store: slug, product: id } = await params;
  const product = await loadStoreProduct(slug, id);
  if (!product) return { title: "Product not found", robots: { index: false } };
  const description = [priceText(product), product.brand].filter(Boolean).join(" · ");
  return {
    title: product.name,
    description,
    openGraph: {
      type: "website",
      title: product.name,
      description,
      url: `${await siteOrigin()}/s/${slug.toLowerCase()}/products/${product.id}`,
    },
  };
}

function ProductNotFound({ slug }: { slug: string }) {
  return (
    <div className="rounded-lg border border-border bg-surface">
      <EmptyState
        icon={PackageSearch}
        title="Product not found"
        description="It may have been removed or the link may be wrong."
        action={
          <Link
            href={`/s/${slug.toLowerCase()}/products`}
            className={buttonClasses({ variant: "secondary" })}
          >
            See all products
          </Link>
        }
      />
    </div>
  );
}

async function StoreProduct({ params }: { params: Params }) {
  const { store: slug, product: id } = await params;
  const [product, store] = await Promise.all([loadStoreProduct(slug, id), loadStore(slug)]);
  if (!product || !store) return <ProductNotFound slug={slug} />;
  const buyer = await loadStoreBuyer(store.slug, store.id);
  const trade = await loadTradeVariantPrices(
    store.slug,
    buyer,
    product.variants.map((variant) => variant.id),
  );
  const base = `/s/${slug.toLowerCase()}/products`;
  const link = `${await siteOrigin()}${base}/${product.id}`;
  const facts = [
    minimumOrderLabel(product.minOrderQty, product.unit),
    packSizeLabel(product.packSize),
  ].filter((fact): fact is string => fact !== null);
  const urls = product.images
    .map((path) => productImageUrl(path))
    .filter((url): url is string => url !== null);

  return (
    <div className="flex flex-col gap-4 lg:gap-6">
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-x-2 text-body text-text-secondary">
          <li>
            <Link
              href={base}
              className="inline-flex min-h-touch items-center gap-1 font-medium text-accent hover:underline lg:min-h-6"
            >
              <ChevronLeft aria-hidden className="size-5" strokeWidth={1.5} />
              All products
            </Link>
          </li>
          {product.category ? (
            <li className="flex items-center gap-2">
              <span aria-hidden>/</span>
              <Link
                href={`${base}${storeProductSearch({ category: product.category.slug })}`}
                className="inline-flex min-h-touch items-center hover:underline lg:min-h-6"
              >
                {product.category.name}
              </Link>
            </li>
          ) : null}
        </ol>
      </nav>
      <article className="grid gap-6 lg:grid-cols-5 lg:gap-10">
        <div className="lg:col-span-2">
          <ProductGallery name={product.name} urls={urls} />
        </div>
        <div className="flex flex-col gap-6 lg:sticky lg:top-6 lg:col-span-3 lg:self-start">
          <div className="flex flex-col gap-2">
            {product.tag ? (
              <Badge tone="neutral" className="self-start">
                {product.tag}
              </Badge>
            ) : null}
            <h2 className="text-title-sm font-semibold text-text sm:text-title">{product.name}</h2>
            {product.brand ? (
              <p className="text-body-lg text-text-secondary">{product.brand}</p>
            ) : null}
          </div>
          <VariantPicker
            optionNames={product.optionNames}
            variants={product.variants}
            trade={trade}
          />
          {store.offersTrade && !buyer ? <TradePricesLink slug={store.slug} /> : null}
          {facts.length > 0 ? (
            <ul className="flex flex-col gap-1 text-body-lg text-text sm:text-body">
              {facts.map((fact) => (
                <li key={fact}>{fact}</li>
              ))}
            </ul>
          ) : null}
          <a
            href={whatsappShareLink(product.name, link)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClasses({ variant: "secondary", className: "sm:self-start" })}
          >
            <WhatsAppMark className="text-accent" />
            Share on WhatsApp
          </a>
          {product.description ? (
            <section className="flex flex-col gap-2 border-t border-border pt-6">
              <h3 className="text-body-lg font-semibold text-text">Description</h3>
              <p className="text-body-lg whitespace-pre-line text-text sm:text-body">
                {product.description}
              </p>
            </section>
          ) : null}
        </div>
      </article>
    </div>
  );
}

function ProductSkeleton() {
  return (
    <div
      className="flex flex-col gap-4 lg:gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading product"
    >
      <Skeleton className="h-6 w-32" />
      <div className="grid gap-6 lg:grid-cols-5 lg:gap-10">
        <Skeleton className="aspect-square w-full rounded-lg lg:col-span-2" />
        <div className="flex flex-col gap-4 lg:col-span-3">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-8 w-40" />
          <div className="flex gap-2">
            <Skeleton className="h-touch w-16 rounded-md" />
            <Skeleton className="h-touch w-16 rounded-md" />
            <Skeleton className="h-touch w-16 rounded-md" />
          </div>
          <Skeleton className="h-touch w-48 rounded-md" />
        </div>
      </div>
    </div>
  );
}

export default function StoreProductPage({ params }: PageProps<"/s/[store]/products/[product]">) {
  return (
    <Suspense fallback={<ProductSkeleton />}>
      <StoreProduct params={params} />
    </Suspense>
  );
}
