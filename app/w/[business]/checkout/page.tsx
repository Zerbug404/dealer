import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getCheckoutSettings } from "@/modules/orders/checkout";
import { defaultOrderPrefix } from "@/modules/orders/rules";
import { Page, PageColumn, PageSkeleton } from "@/ui/page";
import { Skeleton } from "@/ui/skeleton";
import { StorefrontHeader } from "../storefront/storefront-header";
import { loadSellerWorkspace } from "../workspace";
import { CheckoutForm } from "./checkout-form";

export const metadata: Metadata = { title: "Checkout · DEALER" };

async function Checkout({ params }: { params: PageProps<"/w/[business]/checkout">["params"] }) {
  const { business: slug } = await params;
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Checkout settings are owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const { settings, saved } = await getCheckoutSettings(business.id, user.id);

  return (
    <Page>
      <StorefrontHeader slug={business.slug} tab="checkout">
        How buyers receive their orders and what the order message says.
      </StorefrontHeader>
      <CheckoutForm
        slug={business.slug}
        storeName={business.name}
        defaultPrefix={defaultOrderPrefix(business.name)}
        initial={settings}
        everSaved={saved}
      />
    </Page>
  );
}

function CheckoutSkeleton() {
  return (
    <PageSkeleton label="Loading checkout" action tabs>
      <PageColumn>
        <Skeleton className="h-48 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </PageColumn>
    </PageSkeleton>
  );
}

export default function CheckoutPage(props: PageProps<"/w/[business]/checkout">) {
  return (
    <Suspense fallback={<CheckoutSkeleton />}>
      <Checkout params={props.params} />
    </Suspense>
  );
}
