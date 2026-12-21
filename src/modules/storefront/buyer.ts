import { cache } from "react";
import { getCurrentUser } from "@/lib/auth";
import { buyerBusinessesFor, pickBuyer, rememberedBuyer } from "@/modules/pricing/buying-as";
import { myTradeAccess } from "@/modules/pricing/trade-access";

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

/**
 * The approved buyer viewing the store, or null for guests, people without a
 * business, members of the store itself, and businesses without approved access.
 * Cached per request so the layout and the page agree.
 */
export const loadStoreBuyer = cache(
  async (storeSlug: string, storeId: string): Promise<StoreBuyer | null> => {
    const user = await getCurrentUser();
    if (!user) return null;
    const [{ candidates, ownStore }, remembered] = await Promise.all([
      buyerBusinessesFor(user.id, storeId),
      rememberedBuyer(),
    ]);
    // Members of the seller see their own store as customers do: Retail.
    if (ownStore) return null;
    const buyer = pickBuyer(candidates, remembered);
    if (!buyer) return null;
    const access = await myTradeAccess(user.id, storeSlug, buyer.id);
    if (access?.status !== "approved" || !access.listLabel) return null;
    return {
      userId: user.id,
      buyerId: buyer.id,
      label: access.listLabel,
      showRetailStrike: access.showRetailStrike,
    };
  },
);
