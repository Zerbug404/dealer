"use client";

import { exportOrdersAction } from "@/modules/orders/list-actions";
import { ExportButton } from "../export-button";

type Filters = { status?: string; q?: string; from?: string; to?: string };

/** Downloads the orders matching the current tab and filters as CSV. */
export function ExportOrdersButton({ slug, filters }: { slug: string; filters: Filters }) {
  return (
    <ExportButton
      label="Export CSV"
      fileName={`${slug}-orders.csv`}
      noun="order"
      load={() => exportOrdersAction(slug, filters)}
    />
  );
}
