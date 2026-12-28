import { Shapes } from "lucide-react";
import Link from "next/link";
import { storePath } from "@/lib/store-path";
import { ProductPhoto } from "@/ui/product-photo";
import { Skeleton } from "@/ui/skeleton";
import { productCountLabel, storeProductSearch } from "@/modules/storefront/rules";
import type { StoreCategoryTile } from "@/modules/catalog/store";

/** Category tiles that open the products page filtered to that category. */
export function CategoryTiles({ slug, tiles }: { slug: string; tiles: StoreCategoryTile[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
      {tiles.map((tile) => {
        return (
          <li key={tile.slug} className="flex">
            <Link
              href={storePath(slug, `/products${storeProductSearch({ category: tile.slug })}`)}
              className="flex w-full flex-col items-start gap-2 rounded-lg border border-border bg-surface p-3 hover:border-border-strong sm:flex-row sm:items-center sm:gap-3"
            >
              <span className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-accent-tint text-accent">
                {tile.imagePath ? (
                  <ProductPhoto
                    path={tile.imagePath}
                    alt=""
                    fill
                    sizes="48px"
                    className="object-cover"
                  />
                ) : (
                  <Shapes aria-hidden className="size-5.5" strokeWidth={1.5} />
                )}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="line-clamp-2 text-body-lg font-medium break-words text-text sm:text-body">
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

/** Loading placeholder matching the tiles. */
export function CategoryTilesSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-6">
      {Array.from({ length: count }, (_, index) => (
        <Skeleton key={index} className="h-28 rounded-lg sm:h-18" />
      ))}
    </div>
  );
}
