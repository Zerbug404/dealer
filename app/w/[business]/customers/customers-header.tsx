"use client";

import { exportCustomersAction } from "@/modules/orders/customer-export-actions";
import { PageHeader } from "@/ui/page";
import { TabNav } from "@/ui/tab-nav";
import { ExportButton } from "../export-button";

export type CustomersTab = "approved" | "requests" | "guests" | "ended";

/** The Customers title, the export and the tabs with their counts. */
export function CustomersHeader({
  slug,
  tab,
  counts,
  canExport,
}: {
  slug: string;
  tab: CustomersTab;
  counts: Record<CustomersTab, number>;
  /** There is someone to export. */
  canExport: boolean;
}) {
  const base = `/w/${slug}/customers`;
  const tabs = [
    { key: "approved" as const, label: "Trade customers", href: base },
    // Requests are older than these tabs and keep their address.
    { key: "requests" as const, label: "Requests", href: `/w/${slug}/trade-requests` },
    { key: "guests" as const, label: "Guests", href: `${base}?show=guests` },
    { key: "ended" as const, label: "Declined and revoked", href: `${base}?show=ended` },
  ].map(({ key, label, href }) => ({ label, href, active: key === tab, count: counts[key] }));
  return (
    <>
      <PageHeader
        title="Customers"
        titleId="customers-title"
        description={
          tab === "requests"
            ? "Businesses that ask your store for business pricing. Approve them with a price list, or decline."
            : "Businesses that buy at your business prices, and guests who ordered from your store."
        }
        actions={
          canExport ? (
            <ExportButton
              label="Export customers"
              fileName={`${slug}-customers.csv`}
              noun="customer"
              load={() => exportCustomersAction(slug)}
            />
          ) : null
        }
      />
      <TabNav label="Customers to show" tabs={tabs} />
    </>
  );
}
