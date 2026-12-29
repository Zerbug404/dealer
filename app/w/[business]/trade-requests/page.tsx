import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatDateTime } from "@/lib/time";
import { getStorefrontSettings } from "@/modules/accounts/businesses";
import { typeAndCity } from "@/modules/accounts/business-types";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { countOrderCustomers } from "@/modules/orders/order-customers";
import { listPriceLists } from "@/modules/pricing/price-lists";
import { countCustomers } from "@/modules/pricing/trade-customers";
import { listTradeRequests } from "@/modules/pricing/trade-requests";
import { Page, PageSkeleton } from "@/ui/page";
import { CustomersHeader } from "../customers/customers-header";
import { loadSellerWorkspace } from "../workspace";
import { PricingSwitch } from "./pricing-switch";
import { TradeRequestList } from "./trade-request-list";

export const metadata: Metadata = { title: "Trade requests · DEALER" };

async function TradeRequests({
  params,
}: {
  params: PageProps<"/w/[business]/trade-requests">["params"];
}) {
  const { business: slug } = await params;
  const { role, business, user } = await loadSellerWorkspace(slug);
  // Trade access is owner work (docs/glossary.md); the page does not exist for staff.
  if (role !== "owner") notFound();
  const [requests, lists, tradeCounts, { guests, any }, { settings }] = await Promise.all([
    listTradeRequests(business.id, user.id),
    listPriceLists(business.id, user.id),
    countCustomers(business.id, user.id),
    countOrderCustomers(business.id, user.id),
    getStorefrontSettings(business.id, user.id),
  ]);
  return (
    <Page>
      <CustomersHeader
        slug={business.slug}
        tab="requests"
        counts={{ ...tradeCounts, requests: requests.length, guests }}
        canExport={any || tradeCounts.approved > 0}
      />
      {/* Without a price list besides Retail there is nothing to ask for. */}
      {lists.some((list) => !list.isRetail) ? (
        <PricingSwitch slug={business.slug} on={settings.askForPricing} />
      ) : null}
      <TradeRequestList
        slug={business.slug}
        asks={settings.askForPricing}
        lists={lists
          .filter((list) => !list.isRetail)
          .map((list) => ({ id: list.id, name: list.name, label: list.label }))}
        requests={requests.map((request) => ({
          id: request.id,
          buyerName: request.buyerName,
          buyerDetails: typeAndCity(request.buyerType, request.buyerCity),
          whatsapp: request.buyerWhatsapp
            ? {
                shown: formatWhatsapp(request.buyerWhatsapp),
                digits: request.buyerWhatsapp.replace(/\D/g, ""),
              }
            : null,
          message: request.message,
          requestedAt: formatDateTime(request.requestedAt, business.timeZone),
        }))}
      />
    </Page>
  );
}

function TradeRequestsSkeleton() {
  return <PageSkeleton label="Loading trade requests" action tabs />;
}

export default function TradeRequestsPage(props: PageProps<"/w/[business]/trade-requests">) {
  return (
    <Suspense fallback={<TradeRequestsSkeleton />}>
      <TradeRequests params={props.params} />
    </Suspense>
  );
}
