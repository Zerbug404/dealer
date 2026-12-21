// What every store page needs: the store's public profile and its product count.
import { cache } from "react";
import { NotFoundError, withStore } from "@/lib/tenancy";
import type { HomeSectionKind } from "@/modules/accounts/settings";
import { getStoreProfile, type StoreProfile } from "@/modules/accounts/store";
import {
  countStoreProducts,
  getStoreProduct,
  listStoreBrands,
  listStoreCategories,
  listStoreCategoryTiles,
  listStoreProducts,
  type StoreCategory,
  type StoreCategoryTile,
  type StoreProductCard,
  type StoreProductDetail,
} from "@/modules/catalog/store";
import { storeOffersTrade } from "@/modules/pricing/store";
import { stockStatus, storePageSize, type StockStatus, type StoreProductQuery } from "./rules";

export type StoreSummary = StoreProfile & {
  productCount: number;
  /** The store has a price list besides Retail, so buyers can ask for trade prices. */
  offersTrade: boolean;
};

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
      return {
        ...profile,
        productCount: await countStoreProducts(context),
        offersTrade: await storeOffersTrade(context),
      };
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

/** A variant as a buyer sees it: a stock status, never the stock numbers. */
export type StorefrontVariant = {
  id: string;
  sku: string;
  options: Record<string, string>;
  /** Retail price in cents. */
  retailPrice: number;
  /** Null when the business does not track stock for this variant. */
  stock: StockStatus | null;
};

export type StorefrontProduct = Omit<StoreProductDetail, "variants"> & {
  variants: StorefrontVariant[];
};

/**
 * One product of the store, or null when the store or the product is not
 * available there. Stock quantities and low-stock levels are reduced to a
 * status here, so they never reach page data. Cached per request so the page
 * and its metadata share one read.
 */
export const loadStoreProduct = cache(
  async (slug: string, productId: string): Promise<StorefrontProduct | null> => {
    try {
      const product = await withStore(slug, (context) => getStoreProduct(context, productId));
      if (!product) return null;
      return {
        ...product,
        variants: product.variants.map(({ stockQty, lowStockLevel, ...variant }) => ({
          ...variant,
          stock: stockStatus({ stockQty, lowStockLevel }),
        })),
      };
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  },
);

export type StoreHome = {
  categories: StoreCategoryTile[];
  featured: StoreProductCard[];
  newArrivals: StoreProductCard[];
};

/** How many products the Featured and New arrivals sections show. */
export const homeSectionSize = 6;

const homeList = {
  search: "",
  categorySlug: null,
  brand: null,
  minPrice: null,
  maxPrice: null,
  inStock: false,
  limit: homeSectionSize,
  offset: 0,
};

/** What the store home's turned-on sections show. Null when the store is not available. */
export async function loadStoreHome(
  slug: string,
  sections: HomeSectionKind[],
): Promise<StoreHome | null> {
  const wants = new Set(sections);
  try {
    return await withStore(slug, async (context) => ({
      categories: wants.has("categories") ? await listStoreCategoryTiles(context) : [],
      featured: wants.has("featured")
        ? (await listStoreProducts(context, { ...homeList, sort: "newest", featuredOnly: true }))
            .rows
        : [],
      newArrivals: wants.has("new_arrivals")
        ? (await listStoreProducts(context, { ...homeList, sort: "newest" })).rows
        : [],
    }));
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/** All category tiles of the store. Null when the store is not available. */
export async function loadStoreCategories(slug: string): Promise<StoreCategoryTile[] | null> {
  try {
    return await withStore(slug, listStoreCategoryTiles);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}
