"use client";

import { ChevronLeft, ChevronRight, Search } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  use,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
  type TransitionStartFunction,
} from "react";
import { cn } from "@/lib/cn";
import {
  productListSearch,
  productPageSizes,
  type ProductListQuery,
  type ProductPageSize,
} from "@/modules/catalog/rules";
import type { CategoryOption } from "@/modules/catalog/queries";
import { buttonClasses } from "@/ui/button";
import { Input } from "@/ui/input";
import { Select } from "@/ui/select";

type FilterProps = {
  query: ProductListQuery;
  categories: CategoryOption[];
  /** Price lists besides Retail, for the "entered prices" filter. */
  priceLists: { id: string; name: string }[];
};

type ListTransition = { pending: boolean; start: TransitionStartFunction };
const ListTransitionContext = createContext<ListTransition | null>(null);

/**
 * Shares one transition between the filters, the page links and the list, so the
 * list fades while new results load.
 */
export function ProductListState({ children }: { children: ReactNode }) {
  const [pending, start] = useTransition();
  return <ListTransitionContext value={{ pending, start }}>{children}</ListTransitionContext>;
}

/** The list area; fades and is marked busy while new results load. */
export function ProductListBody({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const { pending } = use(ListTransitionContext)!;
  return (
    <div
      aria-busy={pending || undefined}
      className={cn("transition-opacity", pending && "opacity-60", className)}
    >
      {children}
    </div>
  );
}

function useListNavigation(query: ProductListQuery) {
  const router = useRouter();
  const pathname = usePathname();
  const { start } = use(ListTransitionContext)!;
  const href = (change: Partial<ProductListQuery>) =>
    `${pathname}${productListSearch({ ...query, page: 1, ...change })}`;
  const go = (change: Partial<ProductListQuery>) =>
    start(() => router.replace(href(change), { scroll: false }));
  return { go, href };
}

/** Previous or next page. A real link, so it also opens in a new tab. */
export function PageLink({
  query,
  direction,
}: {
  query: ProductListQuery;
  direction: "previous" | "next";
}) {
  const page = query.page + (direction === "next" ? 1 : -1);
  const label = direction === "next" ? "Next page" : "Previous page";
  const Icon = direction === "next" ? ChevronRight : ChevronLeft;
  const router = useRouter();
  const { start } = use(ListTransitionContext)!;
  const { href } = useListNavigation(query);
  const target = href({ page });
  return (
    <Link
      href={target}
      aria-label={label}
      className={buttonClasses({ variant: "secondary", className: "w-touch px-0 sm:w-10" })}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
        event.preventDefault();
        start(() => router.push(target));
      }}
    >
      <Icon aria-hidden strokeWidth={1.5} />
    </Link>
  );
}

/** Search and filters for the products list. Every change updates the URL. */
export function ProductFilters({ query, categories, priceLists }: FilterProps) {
  const { go } = useListNavigation(query);
  const [search, setSearch] = useState(query.search);
  const latest = useRef(query.search);

  // Follow the URL when it changes from outside the box, such as "Clear filters".
  useEffect(() => {
    if (query.search !== latest.current) {
      latest.current = query.search;
      setSearch(query.search);
    }
  }, [query.search]);

  // Search as the person types, a moment after they stop.
  useEffect(() => {
    const value = search.trim();
    if (value === latest.current) return;
    const timer = setTimeout(() => {
      latest.current = value;
      go({ search: value });
    }, 300);
    return () => clearTimeout(timer);
  });

  return (
    <div
      className={cn(
        "grid gap-3 sm:grid-cols-2",
        priceLists.length > 0 ? "lg:grid-cols-6" : "lg:grid-cols-5",
      )}
    >
      <form
        role="search"
        className="relative sm:col-span-2"
        onSubmit={(event) => {
          event.preventDefault();
          latest.current = search.trim();
          go({ search: latest.current });
        }}
      >
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-text-secondary"
          strokeWidth={1.5}
        />
        <Input
          type="search"
          aria-label="Search products"
          placeholder="Name, brand, SKU or barcode"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="pl-10"
        />
      </form>
      <Select
        aria-label="Category"
        value={query.category ?? ""}
        onChange={(event) => go({ category: event.target.value || null })}
      >
        <option value="">All categories</option>
        {categories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
        <option value="none">No category</option>
      </Select>
      <Select
        aria-label="Status"
        value={query.status ?? ""}
        onChange={(event) =>
          go({ status: (event.target.value || null) as ProductListQuery["status"] })
        }
      >
        <option value="">All statuses</option>
        <option value="active">Active</option>
        <option value="hidden">Hidden</option>
      </Select>
      <Select
        aria-label="Stock"
        value={query.stock ?? ""}
        onChange={(event) =>
          go({ stock: (event.target.value || null) as ProductListQuery["stock"] })
        }
      >
        <option value="">All stock</option>
        <option value="in_stock">In stock</option>
        <option value="low">Low stock</option>
        <option value="out">Out of stock</option>
        <option value="untracked">Stock not tracked</option>
      </Select>
      {priceLists.length > 0 ? (
        <Select
          aria-label="Price list"
          value={query.priceList ?? ""}
          onChange={(event) => go({ priceList: event.target.value || null })}
        >
          <option value="">Any prices</option>
          {priceLists.map((list) => (
            <option key={list.id} value={list.id}>
              Entered in {list.name}
            </option>
          ))}
        </Select>
      ) : null}
    </div>
  );
}

/** Rows per page, at the bottom of the list. */
export function PageSizeSelect({ query }: { query: ProductListQuery }) {
  const { go } = useListNavigation(query);
  return (
    <label className="flex items-center gap-3 text-body text-text-secondary">
      Rows per page
      <Select
        className="w-24"
        value={query.perPage}
        onChange={(event) => go({ perPage: Number(event.target.value) as ProductPageSize })}
      >
        {productPageSizes.map((size) => (
          <option key={size} value={size}>
            {size}
          </option>
        ))}
      </Select>
    </label>
  );
}
