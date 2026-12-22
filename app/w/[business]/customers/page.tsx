import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatDateTime } from "@/lib/time";
import { businessTypeLabels, type BusinessType } from "@/modules/accounts/business-types";
import { formatWhatsapp } from "@/modules/accounts/rules";
import {
  countOrderCustomers,
  guestPageSize,
  listOrderCustomers,
} from "@/modules/orders/order-customers";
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
import { CustomersHeader } from "./customers-header";
import { GuestList } from "./guest-list";

export const metadata: Metadata = { title: "Customers · DEALER" };

async function Customers({
  params,
  searchParams,
}: {
  params: PageProps<"/w/[business]/customers">["params"];
  searchParams: PageProps<"/w/[business]/customers">["searchParams"];
}) {
  const [{ business: slug }, { show, customer: customerId }] = await Promise.all([
    params,
    searchParams,
  ]);
  const { role, business, user } = await loadWorkspace(slug);
  // Trade access is owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const [tradeCounts, { guests, any }] = await Promise.all([
    countCustomers(business.id, user.id),
    countOrderCustomers(business.id, user.id),
  ]);
  const header = (tab: "approved" | "guests" | "ended") => (
    <CustomersHeader
      slug={business.slug}
      tab={tab}
      counts={{ ...tradeCounts, guests }}
      canExport={any || tradeCounts.approved > 0}
    />
  );
  if (show === "guests") {
    const rows = await listOrderCustomers(business.id, user.id, {
      guestsOnly: true,
      limit: guestPageSize,
    });
    return (
      <div className="flex flex-col gap-6">
        {header("guests")}
        <GuestList
          slug={business.slug}
          total={guests}
          guests={rows.map((guest) => ({
            name: guest.name,
            shopName: guest.shopName,
            phone: guest.phone,
            whatsapp: formatWhatsapp(`+${guest.phone}`),
            orders: guest.orders,
            openOrders: guest.openOrders,
            lastOrderAt: formatDateTime(guest.lastOrderAt, business.timeZone),
          }))}
        />
      </div>
    );
  }
  const filter: CustomerFilter = show === "ended" ? "ended" : "approved";
  const [customers, lists] = await Promise.all([
    listCustomers(business.id, user.id, filter),
    listPriceLists(business.id, user.id),
  ]);
  // The workspace search opens one customer. One that is no longer approved shows the list.
  const only =
    filter === "approved" ? customers.filter((customer) => customer.id === customerId) : [];
  const shown = only.length > 0 ? only : customers;
  const now = new Date();
  return (
    <div className="flex flex-col gap-6">
      {header(filter)}
      <CustomerList
        slug={business.slug}
        filter={filter}
        showsOne={only.length > 0}
        lists={lists
          .filter((list) => !list.isRetail)
          .map((list) => ({ id: list.id, name: list.name }))}
        customers={shown.map((customer) => {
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
    </div>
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
      <div className="flex flex-wrap gap-2">
        <Skeleton className="h-touch w-28 rounded-md" />
        <Skeleton className="h-touch w-24 rounded-md" />
        <Skeleton className="h-touch w-48 rounded-md" />
      </div>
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
