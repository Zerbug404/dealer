"use client";

import { House, LayoutGrid, ShoppingCart, UserRound } from "lucide-react";
import { usePathname } from "next/navigation";
import { publicStorePath, storePath } from "@/lib/store-path";
import { cartItemCount } from "@/modules/storefront/cart-store";
import { productCountLabel } from "@/modules/storefront/rules";
import { BottomBar, BottomBarLink } from "@/ui/bottom-bar";
import { BuyBar, CartStrip, useBuyItem } from "./buy-bar";
import { useStoreCart } from "./store-cart";

/**
 * The store's main pages, within thumb reach on phones and tablets, with what is in the cart
 * above them. Checkout and a cart with products leave it out: their own button sits there. A
 * product that can be bought shows its own bar instead.
 */
export function StoreBottomBar() {
  const { lines, ready, slug } = useStoreCart();
  const item = useBuyItem();
  const pathname = publicStorePath(usePathname());
  const base = storePath(slug);
  if (pathname.startsWith(`${base}/checkout`)) return null;
  // While the cart is not known yet nothing shows, so the menu does not flash by.
  if (pathname.startsWith(`${base}/cart`) && (!ready || lines.length > 0)) return null;
  if (item) return <BuyBar item={item} />;
  const count = ready ? cartItemCount(lines) : 0;
  return (
    <div
      data-bottom-bar
      className="pointer-events-none sticky bottom-0 z-30 lg:hidden print:hidden"
    >
      <CartStrip />
      <div className="pointer-events-auto">
        <BottomBar label="Store shortcuts">
          <BottomBarLink
            iconSize="lg"
            href={base}
            icon={House}
            label="Home"
            active={pathname === base}
          />
          <BottomBarLink
            iconSize="lg"
            href={`${base}/categories`}
            icon={LayoutGrid}
            label="Categories"
            // The product list belongs to browsing: its categories are one tap apart.
            active={pathname.startsWith(`${base}/categories`) || pathname === `${base}/products`}
          />
          <BottomBarLink
            iconSize="lg"
            href={`${base}/cart`}
            icon={ShoppingCart}
            label="Cart"
            count={count}
            countLabel={productCountLabel(count)}
            active={pathname.startsWith(`${base}/cart`)}
          />
          {/* The buyer's own workspace, with their purchases; signs them in first if needed. */}
          <BottomBarLink
            iconSize="lg"
            href="/w"
            icon={UserRound}
            label="Account"
            prefetch={false}
          />
        </BottomBar>
      </div>
    </div>
  );
}
