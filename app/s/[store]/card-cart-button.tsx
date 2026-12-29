"use client";

import Link from "next/link";
import type { StoreProductCard } from "@/modules/catalog/store";
import { buttonClasses } from "@/ui/button";
import { CartQuantity } from "./cart-quantity";

/** Above the card's link, which covers the whole card. */
const place = "relative z-10 min-w-0 grow";

/**
 * The card's action: adds a product with one variant and then changes its quantity in the cart,
 * or opens the product page to choose options. Absent when out of stock. When nothing could be
 * added, a line under it says why until the next try or until the buyer leaves the page.
 */
export function CardCartButton({ product, href }: { product: StoreProductCard; href: string }) {
  if (product.outOfStock) return null;
  if (!product.onlyVariantId) {
    return (
      <Link
        href={href}
        aria-label={`Select options for ${product.name}`}
        className={buttonClasses({ variant: "tint", size: "snug", className: place })}
      >
        Select options
      </Link>
    );
  }
  return (
    <CartQuantity
      id={`card-quantity-${product.id}`}
      productId={product.id}
      variantId={product.onlyVariantId}
      name={product.name}
      rule={product}
      size="card"
      className={place}
    />
  );
}
