import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getCheckoutSettings } from "@/modules/orders/checkout";
import { defaultOrderPrefix } from "@/modules/orders/rules";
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
  const { settings } = await getCheckoutSettings(business.id, user.id);

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader slug={business.slug} tab="checkout">
        How buyers receive their orders and what the order message says.
      </StorefrontHeader>
      <CheckoutForm
        slug={business.slug}
        storeName={business.name}
        defaultPrefix={defaultOrderPrefix(business.name)}
        initial={settings}
      />
    </div>
  );
}

function CheckoutSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading checkout"
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <Skeleton className="h-touch w-52 rounded-md" />
      <Skeleton className="h-40 w-full max-w-3xl rounded-lg" />
      <Skeleton className="h-56 w-full max-w-3xl rounded-lg" />
      <Skeleton className="h-64 w-full max-w-3xl rounded-lg" />
    </div>
  );
}

export default function CheckoutPage(props: PageProps<"/w/[business]/checkout">) {
  return (
    <Suspense fallback={<CheckoutSkeleton />}>
      <Checkout params={props.params} />
    </Suspense>
  );
}
