import type { Metadata } from "next";
import { Suspense } from "react";
import { buyingChoice } from "@/modules/pricing/buying-as";
import { loadBuying, loadPricingOffer } from "@/modules/storefront/buyer";
import { loadStore } from "@/modules/storefront/queries";
import { CartSkeleton, CartView } from "./cart-view";

// The cart (docs/specs/M4-orders.md, ticket 4). The cart itself lives in the browser;
// the page asks the server for prices each time it is shown, so nothing priced is in
// the page data or any cache.

export const metadata: Metadata = { title: "Cart", robots: { index: false } };

async function Cart({ params }: { params: PageProps<"/s/[store]/cart">["params"] }) {
  const { store: slug } = await params;
  const store = await loadStore(slug);
  // The layout shows the unavailable page.
  if (!store) return null;
  // Members of the store can't order from it, so there is nobody to name.
  const [buying, offer] = await Promise.all([loadBuying(store.id), loadPricingOffer(store)]);
  return (
    <CartView
      slug={store.slug}
      storeId={store.id}
      storeName={store.name}
      offer={offer}
      buying={buying && !buying.ownStore ? buyingChoice(buying) : null}
    />
  );
}

export default function CartPage({ params }: PageProps<"/s/[store]/cart">) {
  return (
    <section aria-labelledby="cart-title" className="flex flex-col gap-6">
      <h2 id="cart-title" className="text-title-sm font-semibold text-text">
        Cart
      </h2>
      <Suspense fallback={<CartSkeleton />}>
        <Cart params={params} />
      </Suspense>
    </section>
  );
}
