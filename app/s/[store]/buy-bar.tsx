"use client";

import { ShoppingCart } from "lucide-react";
import Link from "next/link";
import {
  createContext,
  useContext,
  useLayoutEffect,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import { formatMoney } from "@/lib/money";
import { storePath } from "@/lib/store-path";
import { cartItemCount } from "@/modules/storefront/cart-store";
import { productCountLabel } from "@/modules/storefront/rules";
import { useCartTotal } from "@/modules/storefront/use-cart-total";
import { buttonClasses } from "@/ui/button";
import { CartQuantity, useQuantityInCart } from "./cart-quantity";
import { useStoreCart } from "./store-cart";

/** The variant chosen on the product page the buyer is looking at. */
export type BuyItem = {
  productId: string;
  variantId: string;
  /** The product with its options, for screen readers. */
  name: string;
  /** "Black, 2 m", or empty for a product without options. */
  options: string;
  /** What this buyer pays for one unit, in cents. */
  price: number;
  unit: string;
  minOrderQty: number;
  packSize: number;
  soldOut: boolean;
};

const Item = createContext<BuyItem | null>(null);
const CartTotal = createContext<number | null>(null);
const SetItem = createContext<Dispatch<SetStateAction<BuyItem | null>>>(() => {});

/** Lets a product page put its own bar where the store's menu is on phones and tablets. */
export function BuyBarProvider({ children }: { children: ReactNode }) {
  const [item, setItem] = useState<BuyItem | null>(null);
  const { lines, ready, slug } = useStoreCart();
  // Read here once for both "View cart" buttons, the bar's and the page's.
  const inCart = ready && lines.some((line) => line.variantId === item?.variantId);
  const total = useCartTotal(slug, lines, inCart);
  return (
    <SetItem.Provider value={setItem}>
      <CartTotal.Provider value={total}>
        <Item.Provider value={item}>{children}</Item.Provider>
      </CartTotal.Provider>
    </SetItem.Provider>
  );
}

/** What the bar sells now; null when the page has no bar of its own. */
export function useBuyItem(): BuyItem | null {
  return useContext(Item);
}

/**
 * Shows the bar for `item` while the calling page is on screen. Next keeps a page the buyer
 * left in the document but runs this effect's clean-up, so the store's menu comes back.
 */
export function useBuyBar(item: BuyItem | null) {
  const setItem = useContext(SetItem);
  // The page makes a new object on every render; only its content matters.
  const key = JSON.stringify(item);
  useLayoutEffect(() => {
    const shown = JSON.parse(key) as BuyItem | null;
    setItem(shown);
    return () => setItem((current) => (current === shown ? null : current));
  }, [key, setItem]);
}

/** "View cart" with what is in it, once this product is in the cart. */
export function ViewCartButton({
  variant,
  className,
}: {
  variant: "primary" | "secondary";
  className?: string;
}) {
  const { lines, slug } = useStoreCart();
  const total = useContext(CartTotal);
  const count = productCountLabel(cartItemCount(lines));
  const contents = total === null ? count : `${count}, ${formatMoney(total)}`;
  return (
    <Link
      href={storePath(slug, "/cart")}
      className={buttonClasses({ variant, size: "snug", className })}
    >
      {/* One text for screen readers: two blocks would read as "View cart , 1 product". */}
      <span className="sr-only">{`View cart, ${contents}`}</span>
      <span aria-hidden className="flex flex-col items-center">
        <span className="text-body leading-5">View cart</span>
        <span className="text-caption font-normal tabular-nums">{contents}</span>
      </span>
    </Link>
  );
}

/**
 * The product page's one bottom bar on phones and tablets, in place of the store's menu and as
 * tall. Nothing in the cart: price and Add. This item in the cart: its quantity and View cart.
 * Only others in the cart: the cart, price and Add. With large text the parts take two rows.
 */
export function BuyBar({ item }: { item: BuyItem }) {
  const { lines, ready, slug } = useStoreCart();
  const inCart = useQuantityInCart(item.variantId) > 0 && !item.soldOut;
  const count = ready ? cartItemCount(lines) : 0;
  return (
    <section
      aria-label="Buy this product"
      data-bottom-bar
      className="sticky bottom-0 z-30 border-t border-border bg-surface pb-safe-bottom lg:hidden print:hidden"
    >
      <div className="mx-auto flex min-h-bottom-bar max-w-2xl flex-wrap items-center gap-x-2.5 gap-y-1.5 px-4 py-1.5">
        {inCart ? null : (
          <>
            {count > 0 ? (
              <Link
                href={storePath(slug, "/cart")}
                aria-label={`View cart, ${productCountLabel(count)}`}
                className={buttonClasses({ variant: "secondary", size: "snug" })}
              >
                <span className="relative flex">
                  <ShoppingCart aria-hidden strokeWidth={1.5} />
                  <span
                    aria-hidden
                    className="absolute -top-2 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-caption font-semibold text-text-on-brand tabular-nums"
                  >
                    {count > 99 ? "99+" : count}
                  </span>
                </span>
              </Link>
            ) : null}
            <p className="grow whitespace-nowrap tabular-nums">
              <span className="block text-body-lg leading-5 font-semibold text-text">
                {formatMoney(item.price)}
              </span>
              {/* As wide as the price at most, so a long option name never moves the button. */}
              <span className="block w-0 min-w-full truncate text-caption text-text-secondary">
                {item.options || `per ${item.unit}`}
              </span>
            </p>
          </>
        )}
        {item.soldOut ? (
          <p className="text-body-lg font-medium text-text-secondary">Sold out</p>
        ) : (
          <CartQuantity
            // A new item starts without the last one's messages.
            key={item.variantId}
            id="buy-bar-quantity"
            productId={item.productId}
            variantId={item.variantId}
            name={item.name}
            rule={item}
            size="page"
            className={inCart ? "grow basis-40" : "grow"}
          />
        )}
        {inCart ? <ViewCartButton variant="primary" className="grow basis-36" /> : null}
      </div>
    </section>
  );
}
