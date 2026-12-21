// What every store page needs: the store's public profile and its product count.
import { cache } from "react";
import { NotFoundError, withStore } from "@/lib/tenancy";
import { getStoreProfile, type StoreProfile } from "@/modules/accounts/store";
import {
  countStoreProducts,
  listStoreBrands,
  listStoreCategories,
  listStoreProducts,
  type StoreCategory,
  type StoreProductCard,
} from "@/modules/catalog/store";
import { storePageSize, type StoreProductQuery } from "./rules";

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

export type StoreProductsPage = {
  rows: StoreProductCard[];
  total: number;
  categories: StoreCategory[];
  brands: string[];
};

/** One page of a store's products for the query, with the filter choices. Null when the store is not available. */
export async function loadStoreProducts(
  slug: string,
  query: StoreProductQuery,
): Promise<StoreProductsPage | null> {
  try {
    return await withStore(slug, async (context) => {
      const [list, categories, brands] = [
        await listStoreProducts(context, {
          search: query.search,
          categorySlug: query.category,
          brand: query.brand,
          minPrice: query.minPrice,
          maxPrice: query.maxPrice,
          inStock: query.inStock,
          sort: query.sort,
          limit: storePageSize,
          offset: (query.page - 1) * storePageSize,
        }),
        await listStoreCategories(context),
        await listStoreBrands(context),
      ];
      return { ...list, categories, brands };
    });
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}
