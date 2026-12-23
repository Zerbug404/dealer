import { Package } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { productImageUrl } from "@/lib/storage";
import type { StoreProductCard } from "@/modules/catalog/store";
import type { StoreCard } from "@/modules/storefront/queries";
import { Badge } from "@/ui/badge";
import { CardCartButton } from "./card-cart-button";

/** Retail price only: "Rs 12,990", or "From Rs 12,990" when variants differ. */
export function cardPrice(product: Pick<StoreProductCard, "minPrice" | "maxPrice">): string {
  const price = formatMoney(product.minPrice);
  return product.maxPrice > product.minPrice ? `From ${price}` : price;
}

/** "Rs 10,392", or "From Rs 10,392" when the buyer's variant prices differ. */
function tradeCardPrice(trade: NonNullable<StoreCard["trade"]>): string {
  const price = formatMoney(trade.low);
  return trade.high > trade.low ? `From ${price}` : price;
}

/** The card's price: Retail, or an approved buyer's price with their list label. */
function CardPrice({ product }: { product: StoreCard }) {
  if (!product.trade) {
    return (
      <p className="text-body-lg font-semibold text-text tabular-nums">{cardPrice(product)}</p>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="flex flex-col tabular-nums sm:flex-row sm:flex-wrap sm:items-baseline sm:gap-x-2">
        <span className="sr-only">Your price </span>
        <span className="text-body-lg font-semibold text-text">
          {tradeCardPrice(product.trade)}
        </span>
        {product.trade.strikeRetail ? (
          <s className="text-small text-text-secondary">
            <span className="sr-only">Retail </span>
            {formatMoney(product.minPrice)}
          </s>
        ) : null}
      </p>
      <Badge tone="neutral" className="self-start">
        {product.trade.label}
      </Badge>
    </div>
  );
}

/** A product tile; the whole card links to the product page. */
export function ProductCard({ product, href }: { product: StoreCard; href: string }) {
  const image = productImageUrl(product.coverPath);
  return (
    <article className="relative flex w-full flex-col overflow-hidden rounded-lg border border-border bg-surface hover:border-border-strong">
      <div className="relative aspect-square bg-muted">
        {image ? (
          <Image
            src={image}
            alt=""
            fill
            sizes="(min-width: 1280px) 20vw, (min-width: 640px) 30vw, 50vw"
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
          <div
            className={
              product.trade
                ? "flex min-w-0 flex-1 flex-col items-start gap-2"
                : "flex min-w-0 flex-1 flex-wrap items-center gap-2"
            }
          >
            <CardPrice product={product} />
            {product.outOfStock ? <Badge tone="danger">Out of stock</Badge> : null}
          </div>
          <CardCartButton product={product} href={href} />
        </div>
      </div>
    </article>
  );
}
