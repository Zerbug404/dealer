// The bills list's URL (client-safe): payment tab, search and page
// (docs/specs/M5-billing.md, ticket 6). Anything malformed falls back to the default.
import type { PaymentStatus } from "./schema";

export type BillTab = PaymentStatus | "all";

export type BillListQuery = { tab: BillTab; search: string; page: number };

export const billsPerPage = 50;
export const maxBillSearch = 100;
export const billTabs: readonly BillTab[] = ["unpaid", "part_paid", "paid", "all"];

type Params = Record<string, string | string[] | undefined>;
const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parseBillListQuery(params: Params): BillListQuery {
  const tab = one(params.status) ?? "";
  const page = Number(one(params.page));
  return {
    tab: (billTabs as readonly string[]).includes(tab) ? (tab as BillTab) : "unpaid",
    search: (one(params.q) ?? "").trim().slice(0, maxBillSearch),
    page: Number.isInteger(page) && page >= 1 && page <= 2000 ? page : 1,
  };
}

/** The URL query for a list state, leaving out defaults. */
export function billListHref(query: BillListQuery): string {
  const params = new URLSearchParams();
  if (query.tab !== "unpaid") params.set("status", query.tab);
  if (query.search) params.set("q", query.search);
  if (query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/**
 * What a search looks for: a bill number ("HL-B00012", "B12"), an order number
 * ("HL-00012", "12"), and always the customer's name or shop.
 */
export function readBillSearch(search: string): {
  billNumber: number | null;
  orderNumber: number | null;
  text: string;
} {
  const bill = /^(?:[A-Za-z]{2,6}\s*-?\s*)?B\s*0*(\d{1,9})$/i.exec(search);
  const order = /^(?:[A-Za-z]{2,6}\s*-?\s*)?#?0*(\d{1,9})$/.exec(search);
  return {
    billNumber: bill ? Number(bill[1]) : null,
    orderNumber: !bill && order ? Number(order[1]) : null,
    text: search,
  };
}
