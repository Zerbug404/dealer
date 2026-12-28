import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { maySetUpStore } from "@/modules/accounts/businesses";
import { listPurchases } from "@/modules/orders/order-link";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Page, PageColumn, PageHeader, PageSkeleton } from "@/ui/page";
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
  const { business, user, role } = await loadWorkspace(slug);
  const page = purchasesPageParam(query.page);
  const [{ purchases, total }, invited] = await Promise.all([
    listPurchases(user.id, business.id, page),
    // An owner DEALER invited can turn a business that only buys into one that sells.
    role === "owner" && business.storeState === "none" ? maySetUpStore(user.id) : false,
  ]);
  return (
    <Page>
      <PageHeader
        title="Purchases"
        description={`Orders ${business.name} placed with other stores on DEALER.`}
      />
      {invited ? (
        <PageColumn>
          <Card>
            <CardHeader
              title="DEALER invited you to sell"
              description="Add a store to this business. Your purchases and team stay."
            />
            <CardBody>
              <Link
                href={`/w/${business.slug}/settings`}
                className={buttonClasses({ variant: "secondary" })}
              >
                Add your store
              </Link>
            </CardBody>
          </Card>
        </PageColumn>
      ) : null}
      <PurchaseList
        purchases={purchases}
        total={total}
        page={page}
        path={`/w/${slug}/purchases`}
        timeZone={business.timeZone}
        emptyDescription="Orders you place at other stores while signed in for this business appear here."
      />
    </Page>
  );
}

function PurchasesSkeleton() {
  return <PageSkeleton label="Loading purchases" />;
}

export default function PurchasesPage(props: PageProps<"/w/[business]/purchases">) {
  return (
    <Suspense fallback={<PurchasesSkeleton />}>
      <Purchases params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
