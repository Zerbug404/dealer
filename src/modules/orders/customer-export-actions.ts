"use server";

import { z } from "zod";
import { requireUser } from "@/lib/auth";
import { ForbiddenError, NotFoundError } from "@/lib/tenancy";
import { formatDateTime } from "@/lib/time";
import { getBusinessDetails, listMyBusinesses } from "@/modules/accounts/businesses";
import { listCustomers } from "@/modules/pricing/trade-customers";
import { listOrderCustomers } from "./order-customers";

// Exporting every customer of a business: guests, buying businesses and approved trade
// buyers who have not ordered yet. Owners only (docs/specs/M6-launch.md, ticket 7).

export type CustomerExportResult =
  { ok: true; headers: string[]; rows: string[][] } | { ok: false; error: string };

const maxExportCustomers = 5000;
const slugInput = z.string().min(1).max(60);
const headers = [
  "Customer",
  "Shop",
  "Type",
  "WhatsApp",
  "Delivery address",
  "Price list",
  "Orders",
  "First order",
  "Last order",
];

export async function exportCustomersAction(slug: unknown): Promise<CustomerExportResult> {
  const parsed = slugInput.safeParse(slug);
  const user = await requireUser(
    parsed.success ? `/w/${encodeURIComponent(parsed.data)}/customers` : "/w",
  );
  const business = parsed.success
    ? (await listMyBusinesses(user.id)).find(
        (item) => item.slug === parsed.data && item.status === "active",
      )
    : undefined;
  if (!business) return { ok: false, error: "This business was not found. Reload the page." };
  try {
    const [details, ordered, approved] = await Promise.all([
      getBusinessDetails(business.id, user.id),
      listOrderCustomers(business.id, user.id, { limit: maxExportCustomers + 1 }),
      listCustomers(business.id, user.id, "approved", maxExportCustomers + 1),
    ]);
    const seen = new Set(ordered.map((customer) => customer.buyerBusinessId));
    const waiting = approved.filter((buyer) => !seen.has(buyer.buyerBusinessId));
    if (
      approved.length > maxExportCustomers ||
      ordered.length + waiting.length > maxExportCustomers
    ) {
      return {
        ok: false,
        error: `Export works for up to ${maxExportCustomers.toLocaleString("en-US")} customers.`,
      };
    }
    const timeZone = details?.timeZone ?? "Asia/Colombo";
    const trade = new Map(approved.map((buyer) => [buyer.buyerBusinessId, buyer]));
    return {
      ok: true,
      headers,
      rows: [
        ...ordered.map((customer) => {
          const buyer = customer.buyerBusinessId ? trade.get(customer.buyerBusinessId) : undefined;
          return [
            customer.name,
            customer.shopName ?? buyer?.buyerName ?? "",
            customer.source === "guest" ? "Guest" : "Business",
            // Digits, as in the orders export: a leading "+" reads as a formula.
            customer.phone,
            customer.address ?? "",
            buyer?.priceListName ?? "",
            String(customer.orders),
            formatDateTime(customer.firstOrderAt, timeZone),
            formatDateTime(customer.lastOrderAt, timeZone),
          ];
        }),
        ...waiting.map((buyer) => [
          buyer.buyerName,
          buyer.buyerName,
          "Business",
          "",
          "",
          buyer.priceListName ?? "",
          "0",
          "",
          "",
        ]),
      ],
    };
  } catch (error) {
    if (error instanceof ForbiddenError) {
      return { ok: false, error: "Only an owner can export customers." };
    }
    if (error instanceof NotFoundError) {
      return { ok: false, error: "This business was not found. Reload the page." };
    }
    throw error;
  }
}
