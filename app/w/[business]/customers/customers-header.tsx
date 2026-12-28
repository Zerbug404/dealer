"use client";

import { exportCustomersAction } from "@/modules/orders/customer-export-actions";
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
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1
            id="customers-title"
            tabIndex={-1}
            className="text-title font-semibold text-text outline-none"
          >
            Customers
          </h1>
          <p className="max-w-prose text-body text-text-secondary">
            {tab === "requests"
              ? "Businesses that ask your store for trade prices. Approve them with a price list, or decline."
              : "Businesses that buy at your trade prices, and guests who ordered from your store."}
          </p>
        </div>
        {canExport ? (
          <ExportButton
            label="Export customers"
            fileName={`${slug}-customers.csv`}
            noun="customer"
            load={() => exportCustomersAction(slug)}
          />
        ) : null}
      </div>
      <TabNav label="Customers to show" tabs={tabs} />
    </>
  );
}
