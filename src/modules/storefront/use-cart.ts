"use client";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  parseCart,
  readStoredCart,
  subscribeToCart,
  writeStoredCart,
  type CartLine,
} from "./cart-store";

/**
 * The store's cart in this browser and a way to change it. `ready` is false during
 * the server render and hydration, when the stored cart is not known yet.
 */
export function useCart(storeId: string) {
  const raw = useSyncExternalStore(
    subscribeToCart,
    () => readStoredCart(storeId) ?? "",
    () => null,
  );
  const lines = useMemo(() => parseCart(raw), [raw]);
  const update = useCallback(
    (change: (lines: CartLine[]) => CartLine[]) =>
      writeStoredCart(storeId, change(parseCart(readStoredCart(storeId)))),
    [storeId],
  );
  return { lines, ready: raw !== null, update };
}
