import { Shapes } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { storePath } from "@/lib/store-path";
import { loadStoreCategories } from "@/modules/storefront/queries";
import { buttonClasses } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { Skeleton } from "@/ui/skeleton";
import { CategoryTiles, CategoryTilesSkeleton } from "../category-tiles";

export const metadata: Metadata = { title: "Categories" };

async function StoreCategories({
  params,
}: {
  params: PageProps<"/s/[store]/categories">["params"];
}) {
  const { store } = await params;
  const slug = store.toLowerCase();
  const tiles = await loadStoreCategories(slug);
  if (!tiles) return null;
  return (
    <section className="flex flex-col gap-4" aria-labelledby="store-categories-title">
      <h2 id="store-categories-title" className="text-title-sm font-semibold text-text">
        Categories
      </h2>
      {tiles.length > 0 ? (
        <CategoryTiles slug={slug} tiles={tiles} />
      ) : (
        <div className="rounded-lg border border-border bg-surface">
          <EmptyState
            icon={Shapes}
            title="No categories yet"
            description="This store has not sorted its products into categories."
            action={
              <Link
                href={storePath(slug, "/products")}
                className={buttonClasses({ variant: "secondary" })}
              >
                See all products
              </Link>
            }
          />
        </div>
      )}
    </section>
  );
}

export default function StoreCategoriesPage({ params }: PageProps<"/s/[store]/categories">) {
  return (
    <Suspense
      fallback={
        <div
          className="flex flex-col gap-4"
          role="status"
          aria-busy="true"
          aria-label="Loading categories"
        >
          <Skeleton className="h-7 w-40" />
          <CategoryTilesSkeleton />
        </div>
      }
    >
      <StoreCategories params={params} />
    </Suspense>
  );
}
