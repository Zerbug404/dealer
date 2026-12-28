import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { countBuyersByList } from "@/modules/pricing/trade-customers";
import { PageSkeleton } from "@/ui/page";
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
  return <PageSkeleton label="Loading price lists" action />;
}

export default function PriceListsPage(props: PageProps<"/w/[business]/price-lists">) {
  return (
    <Suspense fallback={<PriceListsSkeleton />}>
      <PriceLists params={props.params} />
    </Suspense>
  );
}
