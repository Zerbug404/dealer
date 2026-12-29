import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { storePath } from "@/lib/store-path";
import { getBusinessDetails, getMyProfile } from "@/modules/accounts/businesses";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { buyingAt, buyingChoice } from "@/modules/pricing/buying-as";
import { loadStore } from "@/modules/storefront/queries";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { CartSkeleton } from "../cart/cart-view";
import { NotInPreview } from "../preview-strip";
import type { CheckoutPrefill } from "../checkout-draft";
import { CheckoutFlow } from "./checkout-flow";

// Checkout (docs/specs/M4-orders.md, ticket 5): details, review, then the order is
// saved and WhatsApp opens. Prices come from the server at each step. A signed-in
// buyer's own name, business and number are filled in; nobody else's ever are.

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

async function prefillFor(userId: string, storeId: string) {
  const [buying, profile] = await Promise.all([buyingAt(userId, storeId), getMyProfile(userId)]);
  if (buying.ownStore) return { ownStore: true as const };
  const { buyer } = buying;
  const details = buyer ? await getBusinessDetails(buyer.id, userId) : null;
  const prefill: CheckoutPrefill = {
    name: profile?.name ?? "",
    phone: details?.whatsapp ? formatWhatsapp(details.whatsapp) : "",
    shopName: details?.name ?? "",
    buying: buyingChoice(buying),
  };
  return { ownStore: false as const, prefill };
}

async function Checkout({ params }: { params: PageProps<"/s/[store]/checkout">["params"] }) {
  const { store: slug } = await params;
  const store = await loadStore(slug);
  // The layout shows the unavailable page.
  if (!store) return null;
  if (store.preview) {
    return <NotInPreview>Buyers can order here once the store is open.</NotInPreview>;
  }
  if (store.demo === "master") {
    return <NotInPreview>This is a demo store, so it takes no orders.</NotInPreview>;
  }
  const user = await getCurrentUser();
  const result = user ? await prefillFor(user.id, store.id) : null;
  if (result?.ownStore) {
    return (
      <Card>
        <CardBody className="flex flex-col items-start gap-3">
          <p className="text-body-lg text-text">
            You work for {store.name}, so you can’t order from this store.
          </p>
          <Link
            href={storePath(store.slug)}
            className={buttonClasses({ variant: "secondary", size: "lg" })}
          >
            Back to the store
          </Link>
        </CardBody>
      </Card>
    );
  }
  return (
    <CheckoutFlow
      slug={store.slug}
      storeName={store.name}
      prefill={result?.prefill ?? null}
      turnstileSiteKey={user ? null : (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? null)}
    />
  );
}

export default function CheckoutPage({ params }: PageProps<"/s/[store]/checkout">) {
  return (
    <section aria-labelledby="checkout-title" className="flex flex-col gap-6">
      <h2 id="checkout-title" className="text-title-sm font-semibold text-text">
        Checkout
      </h2>
      <Suspense fallback={<CartSkeleton />}>
        <Checkout params={params} />
      </Suspense>
    </section>
  );
}
