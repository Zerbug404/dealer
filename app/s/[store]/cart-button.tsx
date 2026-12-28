"use client";

import { ShoppingCart } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { publicStorePath, storePath } from "@/lib/store-path";
import { cartItemCount } from "@/modules/storefront/cart-store";
import { productCountLabel } from "@/modules/storefront/rules";
import { useStoreCart } from "./store-cart";
import { buttonClasses } from "@/ui/button";

/** The header's cart link with the number of products in this browser's cart. */
export function CartButton() {
  const { lines, ready, slug } = useStoreCart();
  const count = ready ? cartItemCount(lines) : 0;
  const href = storePath(slug, "/cart");
  const current = publicStorePath(usePathname()) === href;
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={buttonClasses({ variant: "secondary", size: "lg", className: "shrink-0 px-3" })}
    >
      <ShoppingCart aria-hidden strokeWidth={1.5} />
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
