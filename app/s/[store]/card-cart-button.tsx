"use client";

import { Check, ChevronRight, ShoppingCart } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { StoreProductCard } from "@/modules/catalog/store";
import { smallestQuantity } from "@/modules/orders/rules";
import { Button, buttonClasses } from "@/ui/button";
import { addProblemText } from "@/modules/storefront/cart-store";
import { useStoreCart, type AddResult } from "./store-cart";

const squareButton = "relative z-10 ml-auto size-touch shrink-0 px-0";

/**
 * The card's cart button: adds a product with one variant at its smallest quantity,
 * or opens the product page to choose options. Absent when out of stock. When nothing
 * could be added, a line under the price says why and stays until the next try or until the buyer leaves the page.
 */
export function CardCartButton({ product, href }: { product: StoreProductCard; href: string }) {
  const { add } = useStoreCart();
  const [result, setResult] = useState<AddResult | null>(null);
  // Counts the taps, so the same problem is announced again on a second try.
  const [taps, setTaps] = useState(0);
  const added = result === "added";
  useEffect(() => {
    if (!added) return;
    const timer = window.setTimeout(() => setResult(null), 2000);
    return () => window.clearTimeout(timer);
  }, [added]);
  // Next keeps a page the buyer left; clear the line, since the cart may change meanwhile.
  useEffect(() => () => setResult(null), []);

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
          setTaps((count) => count + 1);
          setResult(add(product.id, variantId, quantity));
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
      <p role="alert" className="w-full text-small text-danger empty:hidden">
        {result && result !== "added" ? <span key={taps}>{addProblemText[result]}</span> : null}
      </p>
    </>
  );
}
