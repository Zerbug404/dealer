import { Package } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { productImageUrl } from "@/lib/storage";
import { orderSizeLines, perUnit } from "@/modules/storefront/price-lines";
import type { StoreCard } from "@/modules/storefront/queries";
import { Badge } from "@/ui/badge";
import { CardCartButton } from "./card-cart-button";
import { OrderSizes } from "./order-sizes";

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
      <span className="text-body-lg font-semibold text-text">
        {high > low ? "From " : null}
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

/** A product tile; the whole card links to the product page. */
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
  const image = productImageUrl(product.coverPath);
  const { low, high } = viewerPrice(product);
  const sizes = orderSizeLines(product, low, high > low);
  return (
    <article className="relative flex w-full flex-col overflow-hidden rounded-lg border border-border bg-surface hover:border-border-strong">
      <div className="relative aspect-square bg-muted">
        {image ? (
          <Image
            src={image}
            alt=""
            fill
            sizes="(min-width: 1280px) 20vw, (min-width: 640px) 30vw, 50vw"
            loading={eager ? "eager" : "lazy"}
            className="object-cover"
          />
        ) : (
          <div className="flex size-full items-center justify-center text-text-secondary">
            <Package aria-hidden className="size-10" strokeWidth={1.5} />
          </div>
        )}
        {product.tag ? (
          <Badge tone="neutral" className="absolute top-2 left-2 bg-surface">
            {product.tag}
          </Badge>
        ) : null}
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 sm:p-4">
        <h3 className="line-clamp-2 text-body-lg font-medium text-text sm:text-body">
          <Link
            href={href}
            className="outline-none after:absolute after:inset-0 after:rounded-lg focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-accent"
          >
            {product.name}
          </Link>
        </h3>
        {product.brand ? <p className="text-small text-text-secondary">{product.brand}</p> : null}
        <div className="mt-auto flex flex-wrap items-end gap-2 pt-2">
          {/* A price too long for a phone card sends the button to the next row. */}
          <div className="flex max-w-full flex-1 flex-wrap items-center gap-2">
            <CardPrice product={product} />
            {product.outOfStock ? <Badge tone="danger">Out of stock</Badge> : null}
          </div>
          <CardCartButton product={product} href={href} />
        </div>
        {product.trade ? (
          <Badge tone="neutral" className="self-start">
            {product.trade.label}
          </Badge>
        ) : null}
        {sizes.length > 0 ? (
          <OrderSizes sizes={sizes} className="text-small text-text-secondary" />
        ) : null}
      </div>
    </article>
  );
}
