// The orders list's URL (client-safe): status tab, search, dates and page
// (docs/specs/M4-orders.md, ticket 7). Anything malformed falls back to the default.
import { orderStatuses, type OrderStatus } from "./rules";

export type OrderTab = OrderStatus | "all";

export type OrderListQuery = {
  tab: OrderTab;
  /** Number, customer name, shop name or phone digits. */
  search: string;
  /** Days in the business's time zone, YYYY-MM-DD, inclusive. */
  from: string | null;
  to: string | null;
  page: number;
};

export const ordersPerPage = 50;
export const maxOrderSearch = 100;

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

function isDay(value: string): boolean {
  if (!dayPattern.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

export function parseOrderListQuery(params: Params): OrderListQuery {
  const tab = one(params.status);
  const search = (one(params.q) ?? "").trim().slice(0, maxOrderSearch);
  let from = one(params.from) ?? "";
  let to = one(params.to) ?? "";
  from = isDay(from) ? from : "";
  to = isDay(to) ? to : "";
  if (from && to && from > to) [from, to] = [to, from];
  const page = Number(one(params.page));
  return {
    tab:
      tab === "all" || (orderStatuses as readonly string[]).includes(tab ?? "")
        ? (tab as OrderTab)
        : "pending",
    search,
    from: from || null,
    to: to || null,
    page: Number.isInteger(page) && page >= 1 && page <= 2000 ? page : 1,
  };
}

/** The URL query for a list state, leaving out defaults. */
export function orderListHref(query: OrderListQuery): string {
  const params = new URLSearchParams();
  if (query.tab !== "pending") params.set("status", query.tab);
  if (query.search) params.set("q", query.search);
  if (query.from) params.set("from", query.from);
  if (query.to) params.set("to", query.to);
  if (query.page > 1) params.set("page", String(query.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/**
 * What a search looks for: an order number when it reads like one ("HL-00012",
 * "12"), phone digits when it has at least four, and always names.
 */
export function readOrderSearch(search: string): {
  number: number | null;
  phoneDigits: string | null;
  text: string;
} {
  const numberMatch = /^(?:[A-Za-z]{2,6}\s*-?\s*)?#?0*(\d{1,9})$/.exec(search);
  // Numbers are stored with the country code, so a local leading 0 is dropped.
  const digits = search.replace(/\D/g, "").replace(/^0/, "");
  return {
    number: numberMatch ? Number(numberMatch[1]) : null,
    phoneDigits: digits.length >= 4 && /^[\d\s()+-]+$/.test(search) ? digits : null,
    text: search,
  };
}
