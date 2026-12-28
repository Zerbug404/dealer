import { ChevronRight, LayoutGrid } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { storePath } from "@/lib/store-path";
import type { StoreCategoryTile } from "@/modules/catalog/store";
import { productCountLabel } from "@/modules/storefront/rules";
import { Skeleton } from "@/ui/skeleton";
import { categoryHref, CategoryPhoto } from "./category-nav";
import styles from "./category-tiles.module.css";

const tile =
  "flex flex-col items-center gap-1.5 rounded-lg text-center text-caption font-medium text-text";
const frame =
  "relative flex size-17 items-center justify-center overflow-hidden rounded-lg border border-border";

/** The store home's categories: one row that scrolls sideways, starting with all of them. */
export function CategoryTiles({ slug, tiles }: { slug: string; tiles: StoreCategoryTile[] }) {
  return (
    <div className={cn("-mx-4 lg:mx-0", styles.tiles)}>
      <ul className="no-scrollbar flex snap-x snap-proximity scroll-px-4 gap-2 overflow-x-auto px-4 py-0.5 lg:px-0.5">
        {tiles.length > 4 ? (
          <li className={cn("shrink-0 snap-start", styles.tile)}>
            <Link href={storePath(slug, "/categories")} className={tile}>
              <span className={cn(frame, "bg-accent-tint text-accent-strong")}>
                <LayoutGrid aria-hidden className="size-5.5" strokeWidth={1.5} />
              </span>
              View all {tiles.length}
            </Link>
          </li>
        ) : null}
        {tiles.map((category) => (
          <li key={category.slug} className={cn("shrink-0 snap-start", styles.tile)}>
            <Link href={categoryHref(slug, category.slug)} className={tile}>
              <span className={cn(frame, "bg-surface")}>
                <CategoryPhoto path={category.imagePath} sizes="68px" />
              </span>
              <span className="line-clamp-4 w-full break-words">{category.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Every category of the store with its number of products. */
export function CategoryList({
  slug,
  categories,
  productCount,
}: {
  slug: string;
  categories: StoreCategoryTile[];
  productCount: number;
}) {
  const rows = [
    {
      key: "",
      href: storePath(slug, "/products"),
      name: "All products",
      count: productCount,
      picture: <LayoutGrid aria-hidden className="size-5.5 text-accent" strokeWidth={1.5} />,
    },
    ...categories.map((category) => ({
      key: category.slug,
      href: categoryHref(slug, category.slug),
      name: category.name,
      count: category.productCount,
      picture: <CategoryPhoto path={category.imagePath} sizes="56px" />,
    })),
  ];
  return (
    <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-surface">
      {rows.map(({ key, href, name, count, picture }) => (
        <li key={key}>
          <Link
            href={href}
            className="flex min-h-18 items-center gap-3 px-3 py-2 text-body-lg font-medium text-text hover:bg-bg focus-visible:-outline-offset-2"
          >
            <span className="relative flex size-14 shrink-0 items-center justify-center">
              {picture}
            </span>
            <span className="min-w-0 flex-1 break-words">{name}</span>
            <span className="text-small font-normal text-text-secondary tabular-nums">
              <span aria-hidden>{count.toLocaleString("en-US")}</span>
              <span className="sr-only">{productCountLabel(count)}</span>
            </span>
            <ChevronRight
              aria-hidden
              className="size-5 shrink-0 text-text-secondary"
              strokeWidth={1.5}
            />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Loading placeholder matching the row of tiles. */
export function CategoryTilesSkeleton() {
  return (
    <div className="flex gap-4 overflow-hidden">
      {Array.from({ length: 5 }, (_, index) => (
        <Skeleton key={index} className="size-17 shrink-0 rounded-lg" />
      ))}
    </div>
  );
}
