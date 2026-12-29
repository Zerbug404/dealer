import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { logoUrl } from "@/lib/storage";
import { typeInCity } from "@/modules/accounts/business-types";
import { loadStore, type StoreSummary } from "@/modules/storefront/queries";
import { deliveryLabel, hasCategoryColumn, productCountLabel } from "@/modules/storefront/rules";
import { Skeleton } from "@/ui/skeleton";
import { BuyBarProvider } from "./buy-bar";
import { ContactOnWhatsApp } from "./contact-whatsapp";
import { DemoStrip } from "./demo-strip";
import { PreviewStrip } from "./preview-strip";
import { StoreBeacon } from "./store-beacon";
import { StoreBottomBar } from "./store-bottom-bar";
import { StoreCartProvider } from "./store-cart";
import { OwnPhotos } from "@/ui/product-photo";
import { PricingLink, StoreAccount, StorePricing } from "./store-account";
import { StoreHeader, type HeaderStore } from "./store-header";

export async function generateMetadata({ params }: LayoutProps<"/s/[store]">): Promise<Metadata> {
  const { store: slug } = await params;
  const store = await loadStore(slug);
  if (!store) return { title: "Store not available · DEALER", robots: { index: false } };
  return {
    title: { default: store.name, template: `%s · ${store.name}` },
    ...(store.preview || store.demo ? { robots: { index: false, follow: false } } : {}),
    description: store.description ?? `${store.name} on DEALER`,
  };
}

/** Same page for an unknown, closed, suspended or mistyped store, so it reveals nothing. */
function StoreUnavailable() {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <div className="flex max-w-sm flex-col items-center gap-2 text-center">
        <h1 className="text-title-sm font-semibold text-text">This store is not available</h1>
        <p className="text-body-lg text-text-secondary">Check the link with the business.</p>
      </div>
    </main>
  );
}

function LegalLink({ href, children }: { href: "/terms" | "/privacy"; children: string }) {
  return (
    <Link
      href={href}
      target="_blank"
      className="inline-flex min-h-touch min-w-touch items-center justify-center underline-offset-4 hover:text-text hover:underline"
    >
      {children}
      <span className="sr-only">(opens in a new tab)</span>
    </Link>
  );
}

function StoreFooter() {
  return (
    <footer className="border-t border-border bg-surface">
      <div className="mx-auto flex w-full max-w-content flex-wrap items-center justify-between gap-x-4 px-4 py-2 text-small text-text-secondary lg:px-6">
        <p>
          Store on{" "}
          <Link
            href="/"
            className="inline-flex min-h-touch items-center font-medium text-accent underline-offset-4 hover:underline"
          >
            DEALER
          </Link>
        </p>
        {/* Guests give their details at checkout. A new tab keeps what they typed there. */}
        <p className="flex gap-4">
          <LegalLink href="/terms">Terms</LegalLink>
          <LegalLink href="/privacy">Privacy</LegalLink>
        </p>
      </div>
    </footer>
  );
}

function headerStore(store: StoreSummary): HeaderStore {
  return {
    slug: store.slug,
    name: store.name,
    logo: logoUrl(store.logoPath),
    about: typeInCity(store.businessType, store.city),
    products: productCountLabel(store.productCount),
    city: store.city,
    pickup: store.checkout.pickup,
    delivery: deliveryLabel(store.checkout),
    categoriesTab: !(
      hasCategoryColumn(store.categories.length) &&
      store.storefront.sections.some(({ kind, enabled }) => kind === "categories" && enabled)
    ),
  };
}

async function StoreFrame({
  params,
  children,
}: {
  params: LayoutProps<"/s/[store]">["params"];
  children: React.ReactNode;
}) {
  const { store: slug } = await params;
  const store = await loadStore(slug);
  if (!store) return <StoreUnavailable />;
  return (
    <StoreCartProvider slug={store.slug} storeId={store.id}>
      <BuyBarProvider>
        <div data-accent={store.storefront.accent} className="flex flex-1 flex-col bg-bg">
          {store.preview ? <PreviewStrip store={store} /> : <StoreBeacon slug={store.slug} />}
          {store.demo ? <DemoStrip store={store} /> : null}
          <StoreHeader
            store={headerStore(store)}
            account={
              <Suspense fallback={<Skeleton className="h-touch w-28 rounded-md" />}>
                <StoreAccount store={store} />
              </Suspense>
            }
            actions={
              <>
                <ContactOnWhatsApp store={store} label="WhatsApp" className="grow sm:grow-0" />
                <Suspense
                  fallback={
                    store.offersTrade && store.storefront.askForPricing ? (
                      <PricingLink slug={store.slug} />
                    ) : null
                  }
                >
                  <StorePricing store={store} />
                </Suspense>
              </>
            }
          />
          <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 pt-3 pb-8 lg:px-6 lg:pt-5 lg:pb-12">
            <OwnPhotos on={store.preview}>{children}</OwnPhotos>
          </main>
          <StoreFooter />
          <StoreBottomBar />
        </div>
      </BuyBarProvider>
    </StoreCartProvider>
  );
}

function StoreSkeleton() {
  return (
    <div className="flex flex-1 flex-col" role="status" aria-busy="true" aria-label="Loading store">
      <div className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-content items-center gap-2.5 px-4 py-2 lg:gap-6 lg:px-6">
          <Skeleton className="h-6 w-23 rounded-md lg:w-sidebar" />
          <Skeleton className="h-touch flex-1 rounded-sm lg:max-w-170" />
        </div>
      </div>
      <div className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-content items-center gap-3 px-4 py-3 lg:px-6">
          <Skeleton className="size-14 rounded-md" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-6 w-56 max-w-full" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-content flex-col gap-3 px-4 pt-3 pb-8 lg:px-6 lg:pt-5">
        <Skeleton className="h-40 w-full rounded-lg" />
      </div>
    </div>
  );
}

export default function StoreLayout({ params, children }: LayoutProps<"/s/[store]">) {
  return (
    <Suspense fallback={<StoreSkeleton />}>
      <StoreFrame params={params}>{children}</StoreFrame>
    </Suspense>
  );
}
