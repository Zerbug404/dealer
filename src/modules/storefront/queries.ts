// What every store page needs: the store's public profile and its product count.
import { cache } from "react";
import { demoKind, type DemoKind } from "@/lib/demo";
import { NotFoundError } from "@/lib/tenancy";
import type { HomeSectionKind } from "@/modules/accounts/settings";
import { getStoreProfile, type StoreProfile } from "@/modules/accounts/store";
import {
  countStoreProducts,
  getStoreProduct,
  listStoreBrands,
  listStoreCategoryTiles,
  listStoreProductCards,
  listStoreProducts,
  listStoreVariantIds,
  type StoreCategoryTile,
  type StoreProductCard,
  type StoreProductDetail,
} from "@/modules/catalog/store";
import { getStoreCheckout, type StoreCheckout } from "@/modules/orders/checkout";
import { smallestQuantity } from "@/modules/orders/rules";
import { storeOffersTrade } from "@/modules/pricing/store";
import {
  storePrices,
  tradeCatalogMaxOffset,
  tradeCatalogPage,
  type TradeCatalogFilter,
} from "@/modules/pricing/trade-prices";
import type { StoreBuyer } from "./buyer";
import { stockStatus, storePageSize, type StockStatus, type StoreProductQuery } from "./rules";
import { viewStore } from "./viewing";

export type StoreSummary = StoreProfile & {
  productCount: number;
  /** Categories with products to show, in the store's order. */
  categories: StoreCategoryTile[];
  checkout: Pick<StoreCheckout, "pickup" | "delivery" | "deliveryFee" | "freeDeliveryOver">;
  /** The store has a price list besides Retail, so buyers can ask for trade prices. */
  offersTrade: boolean;
  /** The store is not open: only its team, or an admin asked to open it, sees this. */
  preview: boolean;
  /** Set for a demo store: the person's own copy, or an example that takes no orders. */
  demo: DemoKind | null;
};

/**
 * The store at `slug`, or null when there is none this person may see (unknown,
 * closed, suspended or malformed slug alike, so a page reveals nothing about which).
 * Cached per request so the layout and the page share one read.
 */
export const loadStore = cache(async (slug: string): Promise<StoreSummary | null> => {
  try {
    return await viewStore(slug, async (context, preview) => {
      const profile = await getStoreProfile(context);
      if (!profile) return null;
      const { pickup, delivery, deliveryFee, freeDeliveryOver } = await getStoreCheckout(context);
      return {
        ...profile,
        preview,
        demo: demoKind(slug),
        productCount: await countStoreProducts(context),
        categories: await listStoreCategoryTiles(context),
        checkout: { pickup, delivery, deliveryFee, freeDeliveryOver },
        offersTrade: await storeOffersTrade(context),
      };
    });
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
});

/** What the bar on order pages shows of a store, or null when this person can't open it. */
export async function loadStoreMark(
  slug: string,
): Promise<{ logoPath: string | null; accent: StoreProfile["storefront"]["accent"] } | null> {
  try {
    return await viewStore(slug, async (context) => {
      const profile = await getStoreProfile(context);
      return profile && { logoPath: profile.logoPath, accent: profile.storefront.accent };
    });
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/** An approved buyer's price on a product card: the range of their list's prices. */
export type TradeCardPrice = {
  low: number;
  high: number;
  label: string;
  /** Show the lowest Retail price crossed out next to the lower trade price. */
  strikeRetail: boolean;
};

/** A product card with the viewer's trade price, or null when they see Retail. */
export type StoreCard = StoreProductCard & { trade: TradeCardPrice | null };

const retailCard = (card: StoreProductCard): StoreCard => ({ ...card, trade: null });

/**
 * Cards for an approved buyer: the page is chosen and ordered on their prices
 * (app.trade_catalog_page), then the cards are read as a guest would read them.
 * The two reads never share a transaction (decision 0009).
 */
async function tradeCards(
  slug: string,
  buyer: StoreBuyer,
  filter: TradeCatalogFilter,
): Promise<{ rows: StoreCard[]; total: number }> {
  if (filter.search) return tradeSearchCards(slug, buyer, filter);
  if (filter.offset > tradeCatalogMaxOffset) {
    // Past the last page the database serves: no cards, but keep the real total
    // so the pager can lead back.
    const first = await tradeCatalogPage(buyer.userId, slug, buyer.buyerId, {
      ...filter,
      limit: 1,
      offset: 0,
    });
    return { rows: [], total: first.total };
  }
  const page = await tradeCatalogPage(buyer.userId, slug, buyer.buyerId, filter);
  const cards = await viewStore(slug, (context) =>
    listStoreProductCards(
      context,
      page.rows.map((row) => row.productId),
    ),
  );
  const prices = new Map(page.rows.map((row) => [row.productId, row]));
  return {
    total: page.total,
    rows: cards.map((card) => {
      const price = prices.get(card.id)!;
      return tradeCard(card, buyer, price.lowPrice, price.highPrice);
    }),
  };
}

function tradeCard(card: StoreProductCard, buyer: StoreBuyer, low: number, high: number) {
  const strikeRetail = buyer.showRetailStrike && low < card.minPrice;
  return { ...card, trade: { low, high, label: buyer.label, strikeRetail } };
}

/** More products than a store can hold, for a search whose every match is priced. */
const allMatches = 1_000_000;

/**
 * A search by an approved buyer. The products are found exactly as for a guest, then
 * priced for the buyer (storePrices, which gives nothing without approved access). Only
 * a price filter or price order needs the prices of every match.
 */
async function tradeSearchCards(
  slug: string,
  buyer: StoreBuyer,
  filter: TradeCatalogFilter,
): Promise<{ rows: StoreCard[]; total: number }> {
  const { minPrice, maxPrice, sort, limit, offset } = filter;
  const byPrice = sort === "price_asc" || sort === "price_desc";
  const priceAll = byPrice || minPrice !== null || maxPrice !== null;
  const { found, variants } = await viewStore(slug, async (context) => {
    const found = await listStoreProducts(context, {
      ...filter,
      minPrice: null,
      maxPrice: null,
      // Equal prices keep the newest first, as in the catalog.
      sort: byPrice ? "newest" : sort,
      ...(priceAll ? { limit: allMatches, offset: 0 } : {}),
    });
    const ids = found.rows.map((card) => card.id);
    return { found, variants: await listStoreVariantIds(context, ids) };
  });
  const prices = await storePrices(
    buyer.userId,
    slug,
    buyer.buyerId,
    [...variants.values()].flat(),
  );
  if (!prices) return { rows: [], total: 0 };
  const cards = found.rows.flatMap((card) => {
    const own = (variants.get(card.id) ?? []).flatMap((id) => prices.get(id)?.price ?? []);
    return own.length > 0 ? [tradeCard(card, buyer, Math.min(...own), Math.max(...own))] : [];
  });
  if (!priceAll) return { rows: cards, total: found.total };
  const matching = cards.filter(
    ({ trade }) =>
      (minPrice === null || trade.low >= minPrice) && (maxPrice === null || trade.low <= maxPrice),
  );
  if (byPrice) {
    const direction = sort === "price_asc" ? 1 : -1;
    matching.sort((a, b) => direction * (a.trade.low - b.trade.low));
  }
  return { rows: matching.slice(offset, offset + limit), total: matching.length };
}

export type StoreProductsPage = {
  rows: StoreCard[];
  total: number;
  brands: string[];
};

/**
 * One page of a store's products for the query, with the filter choices. An approved
 * buyer's page is filtered and sorted on their prices. Null when the store is not
 * available.
 */
export async function loadStoreProducts(
  slug: string,
  query: StoreProductQuery,
  buyer: StoreBuyer | null = null,
): Promise<StoreProductsPage | null> {
  try {
    if (buyer) {
      const [list, brands] = await Promise.all([
        tradeCards(slug, buyer, {
          search: query.search,
          categorySlug: query.category,
          brand: query.brand,
          minPrice: query.minPrice,
          maxPrice: query.maxPrice,
          inStock: query.inStock,
          featuredOnly: false,
          sort: query.sort,
          limit: storePageSize,
          offset: (query.page - 1) * storePageSize,
        }),
        viewStore(slug, listStoreBrands),
      ]);
      return { ...list, brands };
    }
    return await viewStore(slug, async (context) => {
      const [list, brands] = [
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
        await listStoreBrands(context),
      ];
      return { ...list, rows: list.rows.map(retailCard), brands };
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
      const product = await viewStore(slug, (context) => getStoreProduct(context, productId));
      if (!product) return null;
      return {
        ...product,
        variants: product.variants.map(({ stockQty, lowStockLevel, ...variant }) => ({
          ...variant,
          stock: stockStatus({ stockQty, lowStockLevel }, smallestQuantity(product)),
        })),
      };
    } catch (error) {
      if (error instanceof NotFoundError) return null;
      throw error;
    }
  },
);

/** An approved buyer's price for one variant. */
export type TradeVariantPrice = { price: number; strikeRetail: boolean };

/**
 * An approved buyer's prices for a product's variants, by variant id, with their
 * list label; null for everyone who sees Retail.
 */
export async function loadTradeVariantPrices(
  slug: string,
  buyer: StoreBuyer | null,
  variantIds: string[],
): Promise<{ label: string; prices: Record<string, TradeVariantPrice> } | null> {
  if (!buyer || variantIds.length === 0) return null;
  const resolved = await storePrices(buyer.userId, slug, buyer.buyerId, variantIds);
  if (!resolved) return null;
  const prices: Record<string, TradeVariantPrice> = {};
  let label = buyer.label;
  for (const [id, price] of resolved) {
    prices[id] = { price: price.price, strikeRetail: price.strikeRetail };
    // The label read with the prices, so the two always belong to the same list.
    label = price.label ?? label;
  }
  return { label, prices };
}

export type StoreHome = {
  featured: StoreCard[];
  newArrivals: StoreCard[];
};

/** The most products the Featured and New arrivals sections show: two rows of the widest screen. */
export const homeSectionSize = 10;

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

/**
 * What the store home's turned-on sections show, with an approved buyer's prices.
 * Null when the store is not available.
 */
export async function loadStoreHome(
  slug: string,
  sections: HomeSectionKind[],
  buyer: StoreBuyer | null = null,
): Promise<StoreHome | null> {
  const wants = new Set(sections);
  try {
    if (buyer) {
      const section = async (featuredOnly: boolean) =>
        (
          await tradeCards(slug, buyer, {
            ...homeList,
            featuredOnly,
            sort: "newest",
          })
        ).rows;
      const [featured, newArrivals] = await Promise.all([
        wants.has("featured") ? section(true) : [],
        wants.has("new_arrivals") ? section(false) : [],
      ]);
      return { featured, newArrivals };
    }
    return await viewStore(slug, async (context) => ({
      featured: wants.has("featured")
        ? (
            await listStoreProducts(context, { ...homeList, sort: "newest", featuredOnly: true })
          ).rows.map(retailCard)
        : [],
      newArrivals: wants.has("new_arrivals")
        ? (await listStoreProducts(context, { ...homeList, sort: "newest" })).rows.map(retailCard)
        : [],
    }));
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}
