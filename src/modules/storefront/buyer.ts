import { cache } from "react";
import { getCurrentUser } from "@/lib/auth";
import { buyingAt } from "@/modules/pricing/buying-as";
import { myTradeAccess, type MyTradeAccess } from "@/modules/pricing/trade-access";
import type { StoreSummary } from "./queries";
import { pricingOffer, type PricingOffer } from "./rules";

// Who is looking at a store, for prices (docs/specs/M3-pricing.md, "Who is the
// buyer"). Only a signed-in person acting for a business with approved trade access
// at this store gets a buyer; everyone else sees Retail. Reading the session and the
// "buying as" cookie makes every page that calls this dynamic, so its output is
// never cached for anyone else.

export type StoreBuyer = {
  userId: string;
  buyerId: string;
  /** The buyer-facing label of their price list. */
  label: string;
  /** The list shows Retail crossed out next to a lower price. */
  showRetailStrike: boolean;
};

/** Who the signed-in person buys as at the store, or null for a guest. Cached per request. */
export const loadBuying = cache(async (storeId: string) => {
  const user = await getCurrentUser();
  return user ? { userId: user.id, ...(await buyingAt(user.id, storeId)) } : null;
});

type Buying = Awaited<ReturnType<typeof loadBuying>>;

/** The record of the business the person buys as at the store, or null when there is none. */
async function accessAt(storeSlug: string, buying: Buying): Promise<MyTradeAccess | null> {
  // Members of the seller see their own store as customers do: Retail. So does someone with
  // several businesses who has not chosen one: no business's prices are shown for them.
  if (!buying || buying.ownStore || !buying.buyer) return null;
  return myTradeAccess(buying.userId, storeSlug, buying.buyer.id);
}

function toBuyer(buying: Buying, access: MyTradeAccess | null): StoreBuyer | null {
  if (!buying?.buyer || access?.status !== "approved" || !access.listLabel) return null;
  return {
    userId: buying.userId,
    buyerId: buying.buyer.id,
    label: access.listLabel,
    showRetailStrike: access.showRetailStrike,
  };
}

/** The person's business as a buyer with approved trade access at the store, else null. */
export async function approvedBuyer(storeSlug: string, buying: Buying): Promise<StoreBuyer | null> {
  return toBuyer(buying, await accessAt(storeSlug, buying));
}

const loadAccess = cache(async (storeSlug: string, storeId: string) =>
  accessAt(storeSlug, await loadBuying(storeId)),
);

/**
 * The approved buyer viewing the store, or null for guests, people without a
 * business, members of the store itself, and businesses without approved access.
 * Cached per request so the layout and the page agree.
 */
export const loadStoreBuyer = cache(
  async (storeSlug: string, storeId: string): Promise<StoreBuyer | null> =>
    toBuyer(await loadBuying(storeId), await loadAccess(storeSlug, storeId)),
);

/** What the store says about business pricing to this person: an invitation or where they stand. */
export async function loadPricingOffer(
  store: Pick<StoreSummary, "id" | "slug" | "offersTrade" | "storefront">,
): Promise<PricingOffer | null> {
  const access = await loadAccess(store.slug, store.id);
  return pricingOffer(
    { offersTrade: store.offersTrade, asks: store.storefront.askForPricing },
    access?.status ?? null,
  );
}
