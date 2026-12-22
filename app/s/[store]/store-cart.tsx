"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import { storePath } from "@/lib/store-path";
import { addLine } from "@/modules/storefront/cart-store";
import { useCart } from "@/modules/storefront/use-cart";

type StoreCartContext = { slug: string; storeId: string };

const Context = createContext<StoreCartContext | null>(null);

/** Gives every store page the store's cart (decision 0011: one cart per store). */
export function StoreCartProvider({
  slug,
  storeId,
  children,
}: StoreCartContext & { children: ReactNode }) {
  return <Context.Provider value={{ slug, storeId }}>{children}</Context.Provider>;
}

/** The store's cart in this browser, and adding a variant to it. */
export function useStoreCart() {
  const store = useContext(Context);
  if (!store) throw new Error("useStoreCart must be used inside <StoreCartProvider>");
  const { slug, storeId } = store;
  const cart = useCart(storeId);
  const { update } = cart;
  const add = useCallback(
    (productId: string, variantId: string, quantity: number) => {
      update((lines) => addLine(lines, { variantId, quantity }));
      // Counts the add for the store's analytics. Nothing personal is sent.
      if (typeof navigator.sendBeacon === "function") {
        navigator.sendBeacon(
          storePath(slug, "/events"),
          new Blob([JSON.stringify({ event: "add_to_cart", productId })], {
            type: "application/json",
          }),
        );
      }
    },
    [slug, update],
  );
  return { ...cart, slug, add };
}
