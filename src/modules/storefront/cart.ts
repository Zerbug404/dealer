// The cart as a buyer sees it (docs/specs/M4-orders.md, ticket 4). The browser sends
// variant ids and quantities; prices, availability and quantity rules come from the
// database on every view: Retail for everyone except an approved buyer, who gets
// their list's prices. Results are for this person only and are never cached.
import { NotFoundError } from "@/lib/tenancy";
import { getStoreCartVariants, type StoreCartVariant } from "@/modules/catalog/store";
import { getStoreCheckout, type StoreCheckout } from "@/modules/orders/checkout";
import { fitQuantity, smallestQuantity } from "@/modules/orders/rules";
import { storePrices } from "@/modules/pricing/trade-prices";
import { approvedBuyer, loadBuying } from "./buyer";
import { cartSubtotal, type CartLine } from "./cart-store";
import { stockStatus, type StockStatus } from "./rules";
import { viewStore } from "./viewing";

export type CartViewLine = Omit<StoreCartVariant, "stockQty" | "lowStockLevel" | "retailPrice"> & {
  /** The price this buyer pays, in cents. */
  unitPrice: number;
  /** Retail in cents, shown crossed out only when strikeRetail is true. */
  retailPrice: number;
  strikeRetail: boolean;
  quantity: number;
  /** The quantity in the browser's cart was changed to fit the product's rules. */
  adjusted: boolean;
  lineTotal: number;
  stock: StockStatus | null;
};

export type CartView = {
  /**
   * The business the order would be for, from the same check as the prices. Null for a guest, a
   * person buying for themselves, one who has not chosen yet, and members of the store. Pages
   * show the prices only when this is the buyer they name.
   */
  pricedFor: string | null;
  lines: CartViewLine[];
  /** Variant ids in the cart that cannot be ordered now (hidden, removed, out of stock). */
  unavailable: string[];
  /** The buyer's price list label; null for Retail. */
  label: string | null;
  subtotal: number;
  checkout: StoreCheckout;
};

/** The priced cart for whoever is viewing the store, or null when the store is not open. */
export async function loadStoreCart(
  slug: string,
  cart: readonly CartLine[],
): Promise<CartView | null> {
  let read: { storeId: string; variants: StoreCartVariant[]; checkout: StoreCheckout } | null;
  try {
    read = await viewStore(slug, async (context) => ({
      storeId: context.storeId,
      variants: await getStoreCartVariants(
        context,
        cart.map((line) => line.variantId),
      ),
      checkout: await getStoreCheckout(context),
    }));
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
  const byId = new Map(read.variants.map((variant) => [variant.variantId, variant]));
  const buying = await loadBuying(read.storeId);
  const buyer = await approvedBuyer(slug, buying);
  // Prices are read only for an approved buyer, in a separate user transaction.
  const trade =
    buyer && read.variants.length > 0
      ? await storePrices(
          buyer.userId,
          slug,
          buyer.buyerId,
          read.variants.map((variant) => variant.variantId),
        )
      : null;

  const lines: CartViewLine[] = [];
  const unavailable: string[] = [];
  let label: string | null = null;
  for (const item of cart) {
    const variant = byId.get(item.variantId.toLowerCase());
    const stock = variant ? stockStatus(variant, smallestQuantity(variant)) : null;
    if (!variant || stock === "out_of_stock") {
      unavailable.push(item.variantId);
      continue;
    }
    const price = trade?.get(variant.variantId);
    if (price?.label) label = price.label;
    const quantity = fitQuantity(item.quantity, variant);
    const unitPrice = price?.price ?? variant.retailPrice;
    const { stockQty, lowStockLevel, ...fields } = variant;
    void stockQty;
    void lowStockLevel;
    lines.push({
      ...fields,
      unitPrice,
      strikeRetail: price?.strikeRetail ?? false,
      quantity,
      adjusted: quantity !== item.quantity,
      lineTotal: unitPrice * quantity,
      stock,
    });
  }
  // Throws RangeError for totals past the safe integer range; the action refuses those.
  const subtotal = cartSubtotal(lines);
  const pricedFor = buying && !buying.ownStore ? (buying.buyer?.id ?? null) : null;
  return { pricedFor, lines, unavailable, label, subtotal, checkout: read.checkout };
}
