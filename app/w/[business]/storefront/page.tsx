import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getStorefrontSettings } from "@/modules/accounts/businesses";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { homeSectionKinds } from "@/modules/accounts/settings";
import {
  countFeaturedProducts,
  listCategoryOptions,
  linkedProducts,
} from "@/modules/catalog/queries";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { readBannerTarget } from "@/modules/storefront/banner-target";
import { loadStore, loadStoreHome } from "@/modules/storefront/queries";
import { deliveryLabel } from "@/modules/storefront/rules";
import { Page, PageSkeleton } from "@/ui/page";
import { Skeleton } from "@/ui/skeleton";
import { ContactOnWhatsApp } from "../../../s/[store]/contact-whatsapp";
import { homeSectionAlways } from "../../../s/[store]/home-content";
import { PricingLink } from "../../../s/[store]/store-account";
import { loadSellerWorkspace } from "../workspace";
import type { PreviewStore } from "./store-preview";
import { StoreParts, type StorePart } from "./store-parts";
import { StorefrontForm } from "./storefront-form";
import { StorefrontHeader } from "./storefront-header";

export const metadata: Metadata = { title: "Storefront · DEALER" };

const plural = (count: number, one: string, many: string) =>
  count === 1 ? `1 ${one}` : `${count.toLocaleString("en-US")} ${many}`;

/** What buyers can see now, or null when the store can't be shown. */
async function loadPreview(slug: string): Promise<PreviewStore | null> {
  const [store, home] = await Promise.all([
    loadStore(slug),
    loadStoreHome(slug, [...homeSectionKinds]),
  ]);
  if (!store || !home) return null;
  return {
    store,
    home,
    actions: (
      <>
        <ContactOnWhatsApp store={store} label="WhatsApp" className="grow sm:grow-0" />
        {store.offersTrade && store.storefront.askForPricing ? (
          <PricingLink slug={store.slug} />
        ) : null}
      </>
    ),
  };
}

async function Storefront({ params }: { params: PageProps<"/w/[business]/storefront">["params"] }) {
  const { business: slug } = await params;
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Storefront settings are owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const [{ settings, saved }, preview, categories, featured, lists] = await Promise.all([
    getStorefrontSettings(business.id, user.id),
    loadPreview(business.slug),
    listCategoryOptions(business.id, user.id),
    countFeaturedProducts(business.id, user.id),
    listPriceLists(business.id, user.id),
  ]);
  const linked = settings.banners.slides.flatMap(({ link }) => {
    const target = readBannerTarget(business.slug, link);
    return target.kind === "product" ? [target.id] : [];
  });
  const targets = {
    categories: (preview?.store.categories ?? []).map(({ slug, name }) => ({ slug, name })),
    products: Object.fromEntries(await linkedProducts(business.id, user.id, linked)),
  };
  const base = `/w/${business.slug}`;
  const missing = [
    business.logoPath ? null : "logo",
    business.description ? null : "description",
  ].filter((part) => part !== null);
  const checkout = preview?.store.checkout;
  const tradeLists = lists.filter((list) => !list.isRetail).length;
  const parts: StorePart[] = [
    {
      title: "Logo, name and description",
      now: missing.length > 0 ? `${business.name}, no ${missing.join(" or ")} yet` : business.name,
      href: `${base}/settings`,
    },
    {
      title: "WhatsApp and city",
      now: `${formatWhatsapp(business.whatsapp)}, ${business.city}`,
      href: `${base}/settings`,
    },
    {
      title: "Categories",
      now: categories.length > 0 ? plural(categories.length, "category", "categories") : "None yet",
      href: `${base}/products/categories`,
    },
    {
      title: "Featured products",
      now:
        featured > homeSectionAlways
          ? `${featured.toLocaleString("en-US")} marked. Phones show the newest ${homeSectionAlways}`
          : featured > 0
            ? `${plural(featured, "product", "products")} marked`
            : "None yet. Mark them in Products",
      href: `${base}/products`,
    },
    {
      title: "Price lists for business buyers",
      now: tradeLists > 0 ? plural(tradeLists, "list", "lists") : "None. Everyone sees Retail",
      href: `${base}/price-lists`,
    },
    {
      title: "Pickup and delivery",
      now: checkout
        ? [checkout.pickup ? "Pickup" : null, deliveryLabel(checkout)].filter(Boolean).join(", ")
        : "Set on the Checkout tab",
      href: `${base}/checkout`,
    },
  ];

  return (
    <Page>
      <StorefrontHeader slug={business.slug} tab="design">
        How your store looks to buyers.
      </StorefrontHeader>
      <StorefrontForm
        slug={business.slug}
        initial={settings}
        everSaved={saved}
        preview={preview}
        targets={targets}
      >
        <StoreParts parts={parts} />
      </StorefrontForm>
    </Page>
  );
}

function StorefrontSkeleton() {
  return (
    <PageSkeleton label="Loading storefront" action tabs>
      <div className="flex items-start gap-6">
        <div className="flex max-w-3xl min-w-0 flex-1 flex-col gap-6">
          <Skeleton className="h-64 w-full rounded-lg" />
          <Skeleton className="h-48 w-full rounded-lg" />
        </div>
        <Skeleton className="hidden h-128 w-80 shrink-0 rounded-lg xl:block" />
      </div>
    </PageSkeleton>
  );
}

export default function StorefrontPage(props: PageProps<"/w/[business]/storefront">) {
  return (
    <Suspense fallback={<StorefrontSkeleton />}>
      <Storefront params={props.params} />
    </Suspense>
  );
}
