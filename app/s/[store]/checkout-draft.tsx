"use client";

import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import type { BuyingChoice } from "@/modules/pricing/buying-as";

export type CheckoutPrefill = {
  name: string;
  phone: string;
  shopName: string;
  /** Who a signed-in person's order is for: a business of theirs, or themselves without one. */
  buying: BuyingChoice;
};

export type CheckoutDetails = {
  name: string;
  phone: string;
  shopName: string;
  method: "pickup" | "delivery";
  address: string;
  note: string;
};

/** Marks the browser's history entry of the review step, so Back there returns to the details. */
export const reviewMark = "dealerCheckoutReview";
export const onReviewEntry = () => Boolean(window.history.state?.[reviewMark]);

/** A checkout the buyer opened and has not sent. */
type Draft = {
  details: CheckoutDetails;
  /** The buyer whose own details were filled in; null for a guest. */
  filledFrom: CheckoutPrefill | null;
};

const DraftContext = createContext<{
  draft: Draft | null;
  keep: Dispatch<SetStateAction<Draft | null>>;
}>({ draft: null, keep: () => {} });

/**
 * Keeps what was typed at checkout while the buyer opens the cart or another page of the store
 * (decision 0046). It lives in this tab's memory only, never in browser storage: these are
 * names, numbers and addresses.
 */
export function CheckoutDraftProvider({ children }: { children: ReactNode }) {
  const [draft, keep] = useState<Draft | null>(null);
  return <DraftContext.Provider value={{ draft, keep }}>{children}</DraftContext.Provider>;
}

export function useCheckoutDraft() {
  return useContext(DraftContext);
}
