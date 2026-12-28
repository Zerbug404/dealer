import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { loadStore } from "@/modules/storefront/queries";
import { Skeleton } from "@/ui/skeleton";
import { PreviewStrip } from "./preview-strip";
import { StoreBeacon } from "./store-beacon";
import { StoreBottomBar } from "./store-bottom-bar";
import { StoreCartProvider } from "./store-cart";
import { OwnPhotos } from "@/ui/product-photo";
import { StoreHeader } from "./store-header";

export async function generateMetadata({ params }: LayoutProps<"/s/[store]">): Promise<Metadata> {
  const { store: slug } = await params;
  const store = await loadStore(slug);
  if (!store) return { title: "Store not available · DEALER", robots: { index: false } };
  return {
    title: { default: store.name, template: `%s · ${store.name}` },
    ...(store.preview ? { robots: { index: false, follow: false } } : {}),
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
      <div className="mx-auto flex w-full max-w-content items-center justify-between gap-4 px-4 py-2 text-small text-text-secondary lg:px-6">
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
      <div data-accent={store.storefront.accent} className="flex flex-1 flex-col bg-bg">
        {store.preview ? <PreviewStrip store={store} /> : <StoreBeacon slug={store.slug} />}
        <StoreHeader store={store} />
        <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 py-6 lg:px-6 lg:py-8">
          <OwnPhotos on={store.preview}>{children}</OwnPhotos>
        </main>
        <StoreFooter />
        <StoreBottomBar />
      </div>
    </StoreCartProvider>
  );
}

function StoreSkeleton() {
  return (
    <div className="flex flex-1 flex-col" role="status" aria-busy="true" aria-label="Loading store">
      <div className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-content flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center lg:px-6 lg:py-6">
          <div className="flex flex-1 items-center gap-4">
            <Skeleton className="size-16 rounded-md" />
            <div className="flex flex-1 flex-col gap-2">
              <Skeleton className="h-6 w-56 max-w-full" />
              <Skeleton className="h-4 w-32" />
            </div>
          </div>
          <Skeleton className="h-touch w-full rounded-md sm:w-48" />
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-content flex-col gap-3 px-4 py-6 lg:px-6 lg:py-8">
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
