import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatMoney } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/time";
import { typeAndCity } from "@/modules/accounts/business-types";
import { formatWhatsapp } from "@/modules/accounts/rules";
import {
  countOrderCustomers,
  figuresByBuyer,
  guestPageSize,
  listOrderCustomers,
  type BuyerFigures,
} from "@/modules/orders/order-customers";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { nextTradeRequestAt } from "@/modules/pricing/rules";
import {
  countCustomers,
  listCustomers,
  type CustomerFilter,
} from "@/modules/pricing/trade-customers";
import { Page, PageSkeleton } from "@/ui/page";
import { loadSellerWorkspace, loadWaiting } from "../workspace";
import { CustomerList } from "./customer-list";
import { CustomersHeader } from "./customers-header";
import type { CustomerFigures } from "./figures";
import { GuestList } from "./guest-list";

export const metadata: Metadata = { title: "Customers · DEALER" };

function showFigures(figures: BuyerFigures | undefined, timeZone: string): CustomerFigures {
  return {
    orders: (figures?.orders ?? 0).toLocaleString("en-US"),
    total: formatMoney(figures?.confirmedTotal ?? 0),
    lastOrderAt: figures ? formatDate(figures.lastOrderAt, timeZone) : null,
  };
}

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
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Trade access is owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const [tradeCounts, { guests, any }, { tradeRequests }] = await Promise.all([
    countCustomers(business.id, user.id),
    countOrderCustomers(business.id, user.id),
    loadWaiting(slug),
  ]);
  const header = (tab: "approved" | "guests" | "ended") => (
    <CustomersHeader
      slug={business.slug}
      tab={tab}
      counts={{ ...tradeCounts, requests: tradeRequests, guests }}
      canExport={any || tradeCounts.approved > 0}
    />
  );
  if (show === "guests") {
    const rows = await listOrderCustomers(business.id, user.id, {
      guestsOnly: true,
      limit: guestPageSize,
    });
    return (
      <Page>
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
            figures: showFigures(guest, business.timeZone),
          }))}
        />
      </Page>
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
  const figures = await figuresByBuyer(
    business.id,
    user.id,
    shown.map((customer) => customer.buyerBusinessId),
  );
  const now = new Date();
  return (
    <Page>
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
            buyerDetails: typeAndCity(customer.buyerType, customer.buyerCity),
            status: customer.status,
            priceListId: customer.priceListId,
            decidedAt: formatDate(customer.decidedAt, business.timeZone),
            figures: showFigures(figures.get(customer.buyerBusinessId), business.timeZone),
            askAgainAt: askAgain ? formatDateTime(askAgain, business.timeZone) : null,
          };
        })}
      />
    </Page>
  );
}

function CustomersSkeleton() {
  return <PageSkeleton label="Loading customers" action tabs />;
}

export default function CustomersPage(props: PageProps<"/w/[business]/customers">) {
  return (
    <Suspense fallback={<CustomersSkeleton />}>
      <Customers params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
