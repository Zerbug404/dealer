import { Suspense } from "react";
import { loadStoreBuyer } from "@/modules/storefront/buyer";
import { loadStore, loadStoreHome } from "@/modules/storefront/queries";
import { Skeleton } from "@/ui/skeleton";
import { CategoryTilesSkeleton } from "./category-tiles";
import { HomeContent } from "./home-content";

async function StoreHome({ params }: { params: PageProps<"/s/[store]">["params"] }) {
  const { store: rawSlug } = await params;
  const store = await loadStore(rawSlug);
  if (!store) return null;
  const sections = store.storefront.sections.filter((section) => section.enabled);
  const buyer = await loadStoreBuyer(store.slug, store.id);
  const home = await loadStoreHome(
    store.slug,
    sections.map((section) => section.kind),
    buyer,
  );
  if (!home) return null;
  return <HomeContent store={store} home={home} />;
}

function HomeSkeleton() {
  return (
    <div className="flex flex-col gap-5" role="status" aria-busy="true" aria-label="Loading store">
      <CategoryTilesSkeleton />
      <div className="flex flex-col gap-4">
        <Skeleton className="h-7 w-40" />
        <div className="grid gap-3 xs:grid-cols-2 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-5">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="aspect-square w-full rounded-lg" />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function StorePage({ params }: PageProps<"/s/[store]">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <StoreHome params={params} />
    </Suspense>
  );
}
