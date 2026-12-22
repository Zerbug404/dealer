"use client";

import Link from "next/link";
import { cn } from "@/lib/cn";
import { exportCustomersAction } from "@/modules/orders/customer-export-actions";
import { ExportButton } from "../export-button";

export type CustomersTab = "approved" | "guests" | "ended";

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
    { key: "approved", label: "Approved", href: base },
    { key: "guests", label: "Guests", href: `${base}?show=guests` },
    { key: "ended", label: "Declined and revoked", href: `${base}?show=ended` },
  ] as const;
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
            Businesses that buy at your trade prices, and guests who ordered from your store.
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
      <nav aria-label="Customers to show">
        <ul className="flex flex-wrap gap-2">
          {tabs.map((item) => {
            const active = item.key === tab;
            return (
              <li key={item.key}>
                <Link
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex h-touch items-center gap-2 rounded-md border px-4 text-body font-medium",
                    active
                      ? "border-brand-600 bg-brand-50 text-brand-700"
                      : "border-border bg-surface text-text hover:bg-bg",
                  )}
                >
                  {item.label}
                  <span
                    className={cn(
                      "tabular-nums",
                      active ? "text-brand-700" : "text-text-secondary",
                    )}
                  >
                    {counts[item.key].toLocaleString("en-US")}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
