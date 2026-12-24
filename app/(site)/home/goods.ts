"use client";

import { useSyncExternalStore } from "react";
import { trades, type Trade } from "../content";

/*
 * The goods the page is shown with. One choice in the Sell section changes the examples in
 * Buy, Manage and Grow too, so the visitor follows their own kind of business down the page.
 */
let current = 0;
const listeners = new Set<() => void>();

export function chooseGoods(index: number) {
  current = index;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useGoods(): { index: number; trade: Trade } {
  const index = useSyncExternalStore(
    subscribe,
    () => current,
    () => 0,
  );
  return { index, trade: trades[index] ?? trades[0] };
}
