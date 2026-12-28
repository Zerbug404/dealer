"use client";

import { ShoppingCart } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { publicStorePath, storePath } from "@/lib/store-path";
import { cartItemCount } from "@/modules/storefront/cart-store";
import { productCountLabel } from "@/modules/storefront/rules";
import { useStoreCart } from "./store-cart";

/** The bar's cart link with the number of products in this browser's cart. */
export function CartButton() {
  const { lines, ready, slug } = useStoreCart();
  const count = ready ? cartItemCount(lines) : 0;
  const href = storePath(slug, "/cart");
  const current = publicStorePath(usePathname()) === href;
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className="flex min-h-touch items-center gap-2 rounded-md px-3 text-body font-medium text-text transition-colors hover:bg-muted"
    >
      <ShoppingCart aria-hidden className="size-5.5 shrink-0" strokeWidth={1.5} />
      <span aria-hidden>Cart</span>
      {/* One text node: separate hidden spans can read as "Cart , 1 product". */}
      <span className="sr-only">{`Cart, ${productCountLabel(count)}`}</span>
      {count > 0 ? (
        <span
          aria-hidden
          className="min-w-6 rounded-full bg-accent px-2 text-center text-small font-medium text-text-on-brand tabular-nums"
        >
          {count > 999 ? "999+" : count.toLocaleString("en-US")}
        </span>
      ) : null}
    </Link>
  );
}
