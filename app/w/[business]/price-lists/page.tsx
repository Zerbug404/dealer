import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { countBuyersByList } from "@/modules/pricing/trade-customers";
import { Skeleton } from "@/ui/skeleton";
import { loadSellerWorkspace } from "../workspace";
import { PriceListManager } from "./price-list-manager";

export const metadata: Metadata = { title: "Price lists · DEALER" };

async function PriceLists({
  params,
}: {
  params: PageProps<"/w/[business]/price-lists">["params"];
}) {
  const { business: slug } = await params;
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Price lists are owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const [lists, buyers] = await Promise.all([
    listPriceLists(business.id, user.id),
    countBuyersByList(business.id, user.id),
  ]);
  return (
    <PriceListManager
      slug={business.slug}
      lists={lists.map((list) => ({ ...list, buyers: buyers.get(list.id) ?? 0 }))}
    />
  );
}

function PriceListsSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading price lists"
    >
      <div className="flex max-w-3xl flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-2">
          <Skeleton className="h-9 w-44" />
          <Skeleton className="h-5 w-96 max-w-full" />
        </div>
        <Skeleton className="h-10 w-36 rounded-md" />
      </div>
      <Skeleton className="h-72 w-full max-w-3xl rounded-lg" />
    </div>
  );
}

export default function PriceListsPage(props: PageProps<"/w/[business]/price-lists">) {
  return (
    <Suspense fallback={<PriceListsSkeleton />}>
      <PriceLists params={props.params} />
    </Suspense>
  );
}
