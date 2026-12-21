import { Package } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { productImageUrl } from "@/lib/storage";
import type { StoreProductCard } from "@/modules/catalog/store";
import { Badge } from "@/ui/badge";

/** Retail price only: "Rs 12,990", or "From Rs 12,990" when variants differ. */
export function cardPrice(product: Pick<StoreProductCard, "minPrice" | "maxPrice">): string {
  const price = formatMoney(product.minPrice);
  return product.maxPrice > product.minPrice ? `From ${price}` : price;
}

/** A product tile; the whole card links to the product page. */
export function ProductCard({ product, href }: { product: StoreProductCard; href: string }) {
  const image = productImageUrl(product.coverPath);
  return (
    <article className="relative flex w-full flex-col overflow-hidden rounded-lg border border-border bg-surface hover:border-border-strong has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-accent">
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
          <Link href={href} className="outline-none after:absolute after:inset-0">
            {product.name}
          </Link>
        </h3>
        {product.brand ? <p className="text-small text-text-secondary">{product.brand}</p> : null}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-2">
          <p className="text-body-lg font-semibold text-text tabular-nums">{cardPrice(product)}</p>
          {product.outOfStock ? <Badge tone="danger">Out of stock</Badge> : null}
        </div>
      </div>
    </article>
  );
}
