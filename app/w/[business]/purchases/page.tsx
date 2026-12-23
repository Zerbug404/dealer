import type { Metadata } from "next";
import { Suspense } from "react";
import { listPurchases } from "@/modules/orders/order-link";
import { Skeleton } from "@/ui/skeleton";
import { PurchaseList, purchasesPageParam } from "../../../purchase-list";
import { loadWorkspace } from "../workspace";

// Purchases (docs/specs/M4-orders.md, ticket 6): the orders this business placed with
// other stores, newest first. Each opens the buyer's order page.

export const metadata: Metadata = { title: "Purchases · DEALER" };

async function Purchases({
  params,
  searchParams,
}: {
  params: PageProps<"/w/[business]/purchases">["params"];
  searchParams: PageProps<"/w/[business]/purchases">["searchParams"];
}) {
  const [{ business: slug }, query] = await Promise.all([params, searchParams]);
  const { business, user } = await loadWorkspace(slug);
  const page = purchasesPageParam(query.page);
  const { purchases, total } = await listPurchases(user.id, business.id, page);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Purchases</h1>
        <p className="max-w-prose text-body text-text-secondary">
          Orders {business.name} placed with other stores on DEALER.
        </p>
      </div>
      <PurchaseList
        purchases={purchases}
        total={total}
        page={page}
        path={`/w/${slug}/purchases`}
        timeZone={business.timeZone}
        emptyDescription="Orders you place at other stores while signed in for this business appear here."
      />
    </div>
  );
}

function PurchasesSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading purchases"
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-72 w-full max-w-5xl rounded-lg" />
    </div>
  );
}

export default function PurchasesPage(props: PageProps<"/w/[business]/purchases">) {
  return (
    <Suspense fallback={<PurchasesSkeleton />}>
      <Purchases params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
