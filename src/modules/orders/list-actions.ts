"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { getBusinessDetails, listMyBusinesses } from "@/modules/accounts/businesses";
import { parseOrderListQuery } from "./list-query";
import { exportOrders, maxExportOrders } from "./orders-list";
import { orderStatuses, orderStatusLabels } from "./rules";

// Exporting the filtered orders list as CSV rows. Owners and staff may both export
// (staff work orders, docs/glossary.md).

export type OrderExportResult =
  { ok: true; headers: string[]; rows: string[][] } | { ok: false; error: string };

const slugInput = z.string().min(1).max(60);
const day = /^\d{4}-\d{2}-\d{2}$/;
const filterInput = z
  .object({
    status: z.enum([...orderStatuses, "all"]),
    q: z.string().max(200),
    from: z.string().regex(day),
    to: z.string().regex(day),
  })
  .partial()
  .strict();

const headers = [
  "Order",
  "Status",
  "Placed",
  "Customer",
  "Shop",
  "WhatsApp",
  "Type",
  "Price list",
  "Pickup or delivery",
  "Products",
  "Total",
];

export async function exportOrdersAction(
  slug: unknown,
  filters: unknown,
): Promise<OrderExportResult> {
  const parsedSlug = slugInput.safeParse(slug);
  const user = await requireUser(
    parsedSlug.success ? `/w/${encodeURIComponent(parsedSlug.data)}/orders` : "/w",
  );
  const parsedFilters = filterInput.safeParse(filters ?? {});
  const business = parsedSlug.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsedSlug.data && item.status === "active",
      )
    : undefined;
  if (!business) return { ok: false, error: "This business was not found. Reload the page." };
  if (!parsedFilters.success) {
    return { ok: false, error: "The filters could not be read. Reload the page and try again." };
  }
  const query = { ...parseOrderListQuery(parsedFilters.data), page: 1 };
  const details = await getBusinessDetails(business.id, user.id);
  const timeZone = details?.timeZone ?? "Asia/Colombo";
  const { rows, truncated } = await exportOrders(business.id, user.id, query, timeZone);
  if (truncated) {
    return {
      ok: false,
      error: `Export up to ${maxExportOrders.toLocaleString("en-US")} orders at a time. Filter the list first.`,
    };
  }
  return {
    ok: true,
    headers,
    rows: rows.map((row) => [
      row.number,
      orderStatusLabels[row.status],
      formatDateTime(row.submittedAt, timeZone),
      row.customerName,
      row.shopName ?? "",
      row.customerPhone,
      row.source === "business" ? "Business" : "Guest",
      row.priceListName,
      row.method === "delivery" ? "Delivery" : "Pickup",
      String(row.itemCount),
      formatMoney(row.total),
    ]),
  };
}
