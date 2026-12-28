import { LayoutGrid, Shapes } from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { storePath } from "@/lib/store-path";
import type { StoreCategoryTile } from "@/modules/catalog/store";
import { storeProductSearch } from "@/modules/storefront/rules";
import { ProductPhoto } from "@/ui/product-photo";
import { CurrentChip } from "./current-chip";

/** A category's address in the store's product list. */
export function categoryHref(slug: string, category: string): string {
  return storePath(slug, `/products${storeProductSearch({ category })}`);
}

/** A category's picture, whole. */
export function CategoryPhoto({ path, sizes }: { path: string | null; sizes: string }) {
  return path ? (
    <ProductPhoto path={path} alt="" fill sizes={sizes} className="object-contain p-1" />
  ) : (
    <Shapes aria-hidden className="size-5.5 text-accent" strokeWidth={1.5} />
  );
}

type NavProps = {
  slug: string;
  categories: StoreCategoryTile[];
  /** The open category's slug; null for all products, undefined on other pages. */
  current?: string | null;
};

/** Computers: the categories beside the products, for stores with four or more. */
export function CategoryColumn({
  slug,
  categories,
  current,
  productCount,
}: NavProps & { productCount: number }) {
  const item = (active: boolean) =>
    cn(
      "flex min-h-touch items-center gap-2.5 rounded-md py-1 pr-3 pl-2 text-body font-medium transition-colors focus-visible:-outline-offset-2",
      active ? "bg-accent-tint text-accent-strong" : "text-text hover:bg-muted",
    );
  const count = "ml-auto text-small font-normal text-text-secondary tabular-nums";
  const picture = "relative flex size-8 shrink-0 items-center justify-center";
  return (
    <nav
      aria-label="Categories"
      className="hidden rounded-lg border border-border bg-surface p-2 lg:block"
    >
      <ul className="flex flex-col gap-0.5">
        <li>
          <Link
            href={storePath(slug, "/products")}
            aria-current={current === null ? "page" : undefined}
            className={item(current === null)}
          >
            <span className={picture}>
              <LayoutGrid aria-hidden className="size-5" strokeWidth={1.5} />
            </span>
            All products
            <span className={count}>{productCount.toLocaleString("en-US")}</span>
          </Link>
        </li>
        {categories.map((category) => (
          <li key={category.slug}>
            <Link
              href={categoryHref(slug, category.slug)}
              aria-current={current === category.slug ? "page" : undefined}
              className={item(current === category.slug)}
            >
              <span className={picture}>
                <CategoryPhoto path={category.imagePath} sizes="32px" />
              </span>
              <span className="min-w-0 break-words">{category.name}</span>
              <span className={count}>{category.productCount.toLocaleString("en-US")}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Phones, and stores without a category column: one scrolling row above the products. */
export function CategoryChips({
  slug,
  categories,
  current,
  className,
}: NavProps & { className?: string }) {
  if (categories.length === 0) return null;
  const chips = [
    { key: "", href: storePath(slug, "/products"), name: "All", active: current === null },
    ...categories.map((category) => ({
      key: category.slug,
      href: categoryHref(slug, category.slug),
      name: category.name,
      active: current === category.slug,
    })),
  ];
  return (
    <nav aria-label="Categories" className={cn("-mx-4 lg:mx-0", className)}>
      <ul className="no-scrollbar flex gap-2 overflow-x-auto px-4 py-0.5 lg:px-0.5">
        {chips.map(({ key, href, name, active }) => (
          <li key={key} className="shrink-0">
            <CurrentChip href={href} active={active}>
              {name}
            </CurrentChip>
          </li>
        ))}
      </ul>
    </nav>
  );
}
