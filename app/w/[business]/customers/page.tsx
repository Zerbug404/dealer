import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatDateTime } from "@/lib/time";
import { businessTypeLabels, type BusinessType } from "@/modules/accounts/business-types";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { nextTradeRequestAt } from "@/modules/pricing/rules";
import {
  countCustomers,
  listCustomers,
  type CustomerFilter,
} from "@/modules/pricing/trade-customers";
import { Skeleton } from "@/ui/skeleton";
import { loadWorkspace } from "../workspace";
import { CustomerList } from "./customer-list";

export const metadata: Metadata = { title: "Customers · DEALER" };

async function Customers({
  params,
  searchParams,
}: {
  params: PageProps<"/w/[business]/customers">["params"];
  searchParams: PageProps<"/w/[business]/customers">["searchParams"];
}) {
  const [{ business: slug }, { show }] = await Promise.all([params, searchParams]);
  const { role, business, user } = await loadWorkspace(slug);
  // Trade access is owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const filter: CustomerFilter = show === "ended" ? "ended" : "approved";
  const [customers, counts, lists] = await Promise.all([
    listCustomers(business.id, user.id, filter),
    countCustomers(business.id, user.id),
    listPriceLists(business.id, user.id),
  ]);
  const now = new Date();
  return (
    <CustomerList
      slug={business.slug}
      filter={filter}
      counts={counts}
      lists={lists
        .filter((list) => !list.isRetail)
        .map((list) => ({ id: list.id, name: list.name }))}
      customers={customers.map((customer) => {
        const askAgain =
          customer.status === "approved" ? null : nextTradeRequestAt(customer.decidedAt, now);
        return {
          id: customer.id,
          buyerName: customer.buyerName,
          buyerDetails: [
            businessTypeLabels[customer.buyerType as BusinessType] ?? null,
            customer.buyerCity || null,
          ]
            .filter(Boolean)
            .join(" · "),
          status: customer.status,
          priceListId: customer.priceListId,
          decidedAt: formatDateTime(customer.decidedAt, business.timeZone),
          askAgainAt: askAgain ? formatDateTime(askAgain, business.timeZone) : null,
        };
      })}
    />
  );
}

function CustomersSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading customers"
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-touch w-80 max-w-full rounded-md" />
      <Skeleton className="h-72 w-full max-w-3xl rounded-lg" />
    </div>
  );
}

export default function CustomersPage(props: PageProps<"/w/[business]/customers">) {
  return (
    <Suspense fallback={<CustomersSkeleton />}>
      <Customers params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
