"use client";

import { Check, ChevronRight, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { StoreProductCard } from "@/modules/catalog/store";
import { smallestQuantity } from "@/modules/orders/rules";
import { Button, buttonClasses } from "@/ui/button";
import { useStoreCart } from "./store-cart";

const squareButton = "relative z-10 size-touch shrink-0 px-0";

/**
 * The card's cart button: adds a product with one variant at its smallest quantity,
 * or opens the product page to choose options. Absent when out of stock.
 */
export function CardCartButton({ product, href }: { product: StoreProductCard; href: string }) {
  const { add } = useStoreCart();
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setAdded(false), 2000);
    return () => window.clearTimeout(timer);
  }, [added]);

  if (product.outOfStock) return null;
  if (!product.onlyVariantId) {
    return (
      <Link
        href={href}
        aria-label={`Choose options for ${product.name}`}
        className={buttonClasses({ variant: "secondary", size: "lg", className: squareButton })}
      >
        <ChevronRight aria-hidden strokeWidth={1.5} />
      </Link>
    );
  }
  const variantId = product.onlyVariantId;
  const quantity = smallestQuantity(product);
  const addedText = `${quantity.toLocaleString("en-US")} × ${product.name} added to cart`;
  return (
    <>
      <Button
        size="lg"
        className={squareButton}
        aria-label={added ? addedText : `Add ${product.name} to cart`}
        onClick={() => {
          add(product.id, variantId, quantity);
          setAdded(true);
        }}
      >
        {added ? (
          <Check aria-hidden strokeWidth={1.5} />
        ) : (
          <ShoppingCart aria-hidden strokeWidth={1.5} />
        )}
      </Button>
      <span role="status" className="sr-only">
        {added ? addedText : ""}
      </span>
    </>
  );
}
