import { Package } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { orderSizeLines, perUnit } from "@/modules/storefront/price-lines";
import type { StoreCard } from "@/modules/storefront/queries";
import { keepMeasures } from "@/modules/storefront/rules";
import { Badge } from "@/ui/badge";
import { ProductPhoto } from "@/ui/product-photo";
import { CardCartButton } from "./card-cart-button";
import { OrderSizes } from "./order-sizes";
import styles from "./product-grid.module.css";

/** The price this viewer pays: Retail, or an approved buyer's own. The range when variants differ. */
function viewerPrice({ trade, minPrice, maxPrice }: StoreCard): { low: number; high: number } {
  return trade ?? { low: minPrice, high: maxPrice };
}

/** "Rs" stays with its number; only an amount wider than the card, with large text, breaks. */
function unbroken(cents: number): string {
  return formatMoney(cents).replace(" ", "\u00a0");
}

/** "Rs 12,990 / piece", or "From Rs 12,990 / piece" when variants differ. */
function UnitPrice({ product }: { product: StoreCard }) {
  const { low, high } = viewerPrice(product);
  return (
    <>
      {high > low ? <span className="text-small text-text-secondary">From </span> : null}
      <span className={cn("leading-6 font-semibold text-text", styles.price)}>
        {unbroken(low)}
      </span>{" "}
      <span className="text-small text-text-secondary">
        {/* The slash stays with the unit when a narrow card breaks the line. */}
        {perUnit(product.unit).replace("/ ", "/\u00a0")}
      </span>
    </>
  );
}

/** The card's price: Retail, or an approved buyer's price with Retail crossed out. */
function CardPrice({ product }: { product: StoreCard }) {
  if (!product.trade) {
    return (
      <p className="max-w-full wrap-break-word tabular-nums">
        <UnitPrice product={product} />
      </p>
    );
  }
  return (
    <p className="flex max-w-full flex-col wrap-break-word tabular-nums sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-2">
      <span className="sr-only">Your price </span>
      <span>
        <UnitPrice product={product} />
      </span>
      {product.trade.strikeRetail ? (
        <s className="text-small text-text-secondary">
          <span className="sr-only">Retail </span>
          {unbroken(product.minPrice)}
        </s>
      ) : null}
    </p>
  );
}

/** How many of a page's first product photos load at once: the first rows on a phone. */
export const eagerCards = 4;

/** The grid that holds product cards: columns come from the page, spacing and rows from here. */
export const productGrid = cn("grid", styles.grid);

/** A product tile; the whole card links to the product page. Its parent is a `grid` list item. */
export function ProductCard({
  product,
  href,
  eager = false,
}: {
  product: StoreCard;
  href: string;
  /** Loads the photo at once instead of when it scrolls near: for a page's first products. */
  eager?: boolean;
}) {
  const { low, high } = viewerPrice(product);
  const sizes = orderSizeLines(product, low, high > low);
  return (
    // Six parts in a fixed order, some of them empty: the rows the cards of a line share.
    <article
      className={cn(
        "relative flex w-full min-w-0 flex-col overflow-hidden rounded-lg border border-border bg-surface hover:border-border-strong",
        styles.card,
      )}
    >
      {/* The whole photo, centred on the card's own white, however it was cut. */}
      <div className="relative aspect-square w-full p-3 sm:p-4">
        {product.coverPath ? (
          <div className="relative size-full">
            <ProductPhoto
              path={product.coverPath}
              alt=""
              fill
              sizes="(min-width: 1280px) 20vw, (min-width: 640px) 30vw, 50vw"
              loading={eager ? "eager" : "lazy"}
              className="object-contain"
            />
          </div>
        ) : (
          <div className="flex size-full items-center justify-center rounded-md bg-muted text-text-secondary">
            <Package aria-hidden className="size-10" strokeWidth={1.5} />
          </div>
        )}
        {product.tag ? (
          <Badge tone="accent" className="absolute top-2 left-2">
            {product.tag}
          </Badge>
        ) : null}
      </div>
      <h3 className="mx-3 line-clamp-2 text-body font-medium wrap-break-word text-text sm:mx-4">
        <Link
          href={href}
          className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
        >
          {keepMeasures(product.name)}
        </Link>
      </h3>
      <p className="truncate px-3 pt-0.5 text-small text-text-secondary sm:px-4">{product.brand}</p>
      <div className="flex max-w-full flex-col items-start gap-1 px-3 pt-1.5 sm:px-4">
        <CardPrice product={product} />
        {product.trade ? <Badge tone="neutral">{product.trade.label}</Badge> : null}
        {product.outOfStock ? <Badge tone="danger">Out of stock</Badge> : null}
      </div>
      <div className="px-3 sm:px-4">
        {sizes.length > 0 ? (
          <OrderSizes sizes={sizes} className="text-small text-text-secondary" />
        ) : null}
      </div>
      {/* At the foot of every card, so the buttons of a row stand in one line. */}
      <div className="mt-auto flex flex-wrap content-end gap-2 px-3 pt-2.5 pb-3 sm:px-4 sm:pb-4">
        <CardCartButton product={product} href={href} />
      </div>
    </article>
  );
}
