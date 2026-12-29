"use client";
import { useEffect, useMemo, useState } from "react";
import { loadCartAction } from "./cart-actions";
import { knownTotal, type CartLine } from "./cart-store";

const noPrices: ReadonlyMap<string, number> = new Map();

/**
 * The cart's total in cents for a "View cart" button, or null while it is not known. The server
 * prices the cart for whoever is looking, once for each set of products; more or fewer of the
 * same product needs no new read. The cart page stays the place that settles removed products
 * and changed quantities, so with either there is no total here. `wanted` is false while the
 * button is not on the page, and then nothing is asked.
 */
export function useCartTotal(slug: string, lines: CartLine[], wanted: boolean): number | null {
  const [prices, setPrices] = useState(noPrices);
  const products = lines
    .map((line) => line.variantId)
    .sort()
    .join();
  useEffect(() => {
    if (!wanted || products === "") return;
    let current = true;
    const timer = window.setTimeout(() => {
      loadCartAction(slug, lines).then(
        (result) => {
          if (!current) return;
          const sound = result.ok && !result.cart.lines.some((line) => line.adjusted);
          setPrices(
            sound
              ? new Map(result.cart.lines.map((line) => [line.variantId, line.unitPrice]))
              : noPrices,
          );
        },
        () => {
          if (current) setPrices(noPrices);
        },
      );
    }, 250);
    return () => {
      current = false;
      window.clearTimeout(timer);
      // The store's frame outlives its pages: never keep one buyer's prices for the next.
      setPrices(noPrices);
    };
    // `products` stands for the lines: quantities don't change the prices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, products, wanted]);
  return useMemo(() => knownTotal(lines, prices), [lines, prices]);
}
