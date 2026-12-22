"use client";

import { ShoppingCart } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cartItemCount } from "@/modules/storefront/cart-store";
import { useCart } from "@/modules/storefront/use-cart";
import { buttonClasses } from "@/ui/button";

/** The header's cart link with the number of items in this browser's cart. */
export function CartButton({ slug, storeId }: { slug: string; storeId: string }) {
  const { lines, ready } = useCart(storeId);
  const count = ready ? cartItemCount(lines) : 0;
  const href = `/s/${slug}/cart`;
  const current = usePathname().toLowerCase() === href;
  return (
    <Link
      href={href}
      aria-current={current ? "page" : undefined}
      className={buttonClasses({ variant: "secondary", size: "lg", className: "shrink-0 px-3" })}
    >
      <ShoppingCart aria-hidden strokeWidth={1.5} />
      <span className="sr-only">Cart</span>
      <span className="sr-only">{count === 1 ? ", 1 item" : `, ${count} items`}</span>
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
