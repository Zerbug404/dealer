// What every store page needs: the store's public profile and its product count.
import { cache } from "react";
import { NotFoundError, withStore } from "@/lib/tenancy";
import { getStoreProfile, type StoreProfile } from "@/modules/accounts/store";
import { countStoreProducts } from "@/modules/catalog/store";

export type StoreSummary = StoreProfile & { productCount: number };

/**
 * The store at `slug`, or null when there is no active store there (unknown,
 * suspended or malformed slug alike, so a page reveals nothing about which).
 * Cached per request so the layout and the page share one read.
 */
export const loadStore = cache(async (slug: string): Promise<StoreSummary | null> => {
  try {
    return await withStore(slug, async (context) => {
      const profile = await getStoreProfile(context);
      if (!profile) return null;
      return { ...profile, productCount: await countStoreProducts(context) };
    });
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
});
