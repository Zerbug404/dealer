import { Shapes } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { productImageUrl } from "@/lib/storage";
import { productCountLabel, storeProductSearch } from "@/modules/storefront/rules";
import type { StoreCategoryTile } from "@/modules/catalog/store";

/** Category tiles that open the products page filtered to that category. */
export function CategoryTiles({ slug, tiles }: { slug: string; tiles: StoreCategoryTile[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
      {tiles.map((tile) => {
        const image = productImageUrl(tile.imagePath);
        return (
          <li key={tile.slug} className="flex">
            <Link
              href={`/s/${slug}/products${storeProductSearch({ category: tile.slug })}`}
              className="flex w-full items-center gap-3 rounded-lg border border-border bg-surface p-3 hover:border-border-strong"
            >
              <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-accent-tint text-accent">
                {image ? (
                  <Image src={image} alt="" fill sizes="48px" className="object-cover" />
                ) : (
                  <Shapes aria-hidden className="size-6" strokeWidth={1.5} />
                )}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-body-lg font-medium text-text sm:text-body">
                  {tile.name}
                </span>
                <span className="text-small text-text-secondary tabular-nums">
                  {productCountLabel(tile.productCount)}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
