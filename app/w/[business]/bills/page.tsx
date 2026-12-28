import { ChevronLeft, ChevronRight, ReceiptText, Search } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { listBills, type BillListRow } from "@/modules/billing/bills-list";
import {
  billListHref,
  billsPerPage,
  billTabs,
  maxBillSearch,
  parseBillListQuery,
  type BillListQuery,
  type BillTab,
} from "@/modules/billing/list-query";
import { paymentStatusLabels } from "@/modules/billing/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Input } from "@/ui/input";
import { Skeleton } from "@/ui/skeleton";
import { loadSellerWorkspace } from "../workspace";

// Bills (docs/specs/M5-billing.md, ticket 6): every bill the business issued, by
// payment status, with search. Owners and staff both see them.

export const metadata: Metadata = { title: "Bills · DEALER" };

const tabLabels: Record<BillTab, string> = { ...paymentStatusLabels, all: "All" };
const emptyText: Record<BillTab, string> = {
  unpaid: "Bills with no payment yet appear here.",
  part_paid: "Bills with some of the total paid appear here.",
  paid: "Bills paid in full appear here.",
  all: "Generate a bill from a confirmed order. It appears here.",
};
const tones: Record<BillListRow["status"], BadgeTone> = {
  unpaid: "warning",
  part_paid: "neutral",
  paid: "brand",
};
const count = new Intl.NumberFormat("en-US");

function Status({ row }: { row: BillListRow }) {
  return row.voided ? (
    <Badge tone="outline">Void</Badge>
  ) : (
    <Badge tone={tones[row.status]}>{paymentStatusLabels[row.status]}</Badge>
  );
}

function BillTable({
  rows,
  base,
  ordersBase,
  timeZone,
}: {
  rows: BillListRow[];
  base: string;
  ordersBase: string;
  timeZone: string;
}) {
  return (
    <>
      <table className="hidden w-full text-left lg:table">
        <caption className="sr-only">Bills</caption>
        <thead className="border-b border-border bg-surface text-small font-medium text-text-secondary">
          <tr>
            <th scope="col" className="py-3 pr-3 pl-5 font-medium">
              Bill
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Order
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Customer
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Issued
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Total
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Balance
            </th>
            <th scope="col" className="py-3 pr-5 pl-3 font-medium">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border text-body">
          {rows.map((row) => (
            <tr key={row.id} className="h-16">
              <td className="py-2 pr-3 pl-5">
                <Link
                  href={`${base}/${row.id}`}
                  aria-label={`Open bill ${row.number}`}
                  className="font-mono font-medium text-accent underline-offset-4 hover:underline"
                >
                  {row.number}
                </Link>
              </td>
              <td className="px-3 py-2">
                <Link
                  href={`${ordersBase}?order=${row.orderId}`}
                  aria-label={`Open order ${row.orderNumber}`}
                  className="font-mono text-text-secondary underline-offset-4 hover:underline"
                >
                  {row.orderNumber}
                </Link>
              </td>
              <td className="max-w-xs px-3 py-2">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-text">{row.customerName}</span>
                  {row.shopName ? (
                    <span className="truncate text-small text-text-secondary">{row.shopName}</span>
                  ) : null}
                </span>
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-text-secondary">
                {formatDate(row.issuedAt, timeZone)}
              </td>
              <td className="px-3 py-2 text-right font-medium text-text tabular-nums">
                {formatMoney(row.total)}
              </td>
              <td className="px-3 py-2 text-right text-text tabular-nums">
                {formatMoney(row.balance)}
              </td>
              <td className="py-2 pr-5 pl-3">
                <Status row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-border lg:hidden">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              href={`${base}/${row.id}`}
              className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-bg"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-body text-text">{row.customerName}</span>
                <span className="flex flex-wrap gap-x-1 text-small text-text-secondary">
                  <span className="font-mono">{row.number}</span>
                  <span className="whitespace-nowrap">· {formatDate(row.issuedAt, timeZone)}</span>
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-body font-medium text-text tabular-nums">
                  {formatMoney(row.total)}
                </span>
                {!row.voided && row.status === "part_paid" ? (
                  <span className="text-small text-text-secondary tabular-nums">
                    {formatMoney(row.balance)} due
                  </span>
                ) : null}
                <Status row={row} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function PageLink({
  base,
  query,
  direction,
}: {
  base: string;
  query: BillListQuery;
  direction: "previous" | "next";
}) {
  const Icon = direction === "next" ? ChevronRight : ChevronLeft;
  const page = query.page + (direction === "next" ? 1 : -1);
  return (
    <Link
      href={`${base}${billListHref({ ...query, page })}`}
      aria-label={direction === "next" ? "Next page" : "Previous page"}
      className={buttonClasses({ variant: "secondary", className: "w-touch px-0 sm:w-10" })}
    >
      <Icon aria-hidden strokeWidth={1.5} />
    </Link>
  );
}

async function Bills({
  params,
  searchParams,
}: {
  params: PageProps<"/w/[business]/bills">["params"];
  searchParams: PageProps<"/w/[business]/bills">["searchParams"];
}) {
  const [{ business: slug }, raw] = await Promise.all([params, searchParams]);
  const { business, user } = await loadSellerWorkspace(slug);
  const query = parseBillListQuery(raw);
  const { rows, total, counts } = await listBills(business.id, user.id, query);
  const base = `/w/${business.slug}/bills`;
  const pages = Math.max(1, Math.ceil(total / billsPerPage));
  const first = (query.page - 1) * billsPerPage + 1;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Bills</h1>
        <p className="max-w-prose text-body text-text-secondary">
          Bills you issued from orders, newest first.
        </p>
      </div>
      <nav aria-label="Payment status">
        <ul className="-m-1 flex gap-2 overflow-x-auto p-1">
          {billTabs.map((tab) => {
            const active = tab === query.tab;
            return (
              <li key={tab} className="shrink-0">
                <Link
                  href={`${base}${billListHref({ ...query, tab, page: 1 })}`}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex h-touch items-center gap-2 rounded-md border px-4 text-body font-medium",
                    active
                      ? "border-brand-600 bg-brand-50 text-brand-700"
                      : "border-border bg-surface text-text hover:bg-bg",
                  )}
                >
                  {tabLabels[tab]}
                  <span
                    className={cn(
                      "tabular-nums",
                      active ? "text-brand-700" : "text-text-secondary",
                    )}
                  >
                    {count.format(counts[tab])}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <form
        action={base}
        method="get"
        role="search"
        aria-label="Search bills"
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        {query.tab !== "unpaid" ? <input type="hidden" name="status" value={query.tab} /> : null}
        <div className="flex flex-col gap-2 sm:w-80">
          <label htmlFor="bills-q" className="text-body font-medium text-text">
            Search
          </label>
          <Input
            id="bills-q"
            name="q"
            type="search"
            defaultValue={query.search}
            maxLength={maxBillSearch}
            placeholder="Bill number, order number or customer"
          />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={buttonClasses({ variant: "secondary" })}>
            <Search aria-hidden strokeWidth={1.5} />
            Search
          </button>
          {query.search && rows.length > 0 ? (
            <Link
              href={`${base}${billListHref({ ...query, search: "", page: 1 })}`}
              className={buttonClasses({ variant: "ghost" })}
            >
              Clear
            </Link>
          ) : null}
        </div>
      </form>
      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          query.search ? (
            <EmptyState
              icon={ReceiptText}
              title="No bills match"
              description="Try a bill number, an order number, a customer or a shop."
              action={
                <Link
                  href={`${base}${billListHref({ ...query, search: "", page: 1 })}`}
                  className={buttonClasses({ variant: "secondary" })}
                >
                  Clear search
                </Link>
              }
            />
          ) : query.page > 1 && total > 0 ? (
            <EmptyState
              icon={ReceiptText}
              title="No bills on this page"
              description="Go back to the first page to see your bills."
              action={
                <Link
                  href={`${base}${billListHref({ ...query, page: 1 })}`}
                  className={buttonClasses({ variant: "secondary" })}
                >
                  Go to first page
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon={ReceiptText}
              title={
                query.tab === "all"
                  ? "No bills yet"
                  : `No ${tabLabels[query.tab].toLowerCase()} bills`
              }
              description={emptyText[query.tab]}
            />
          )
        ) : (
          <>
            <BillTable
              rows={rows}
              base={base}
              ordersBase={`/w/${business.slug}/orders`}
              timeZone={business.timeZone}
            />
            <div className="flex min-h-touch items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
              <span className="mr-auto text-body text-text-secondary tabular-nums">
                Showing {count.format(first)}–{count.format(first + rows.length - 1)} of{" "}
                {count.format(total)} {total === 1 ? "bill" : "bills"}
              </span>
              {query.page > 1 ? <PageLink base={base} query={query} direction="previous" /> : null}
              {query.page < pages ? <PageLink base={base} query={query} direction="next" /> : null}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function BillsSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true" aria-label="Loading bills">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-32" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <div className="-m-1 flex gap-2 overflow-hidden p-1">
        {billTabs.map((tab) => (
          <Skeleton key={tab} className="h-touch w-28 rounded-md" />
        ))}
      </div>
      <Skeleton className="h-touch w-full max-w-md rounded-md" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
    </div>
  );
}

export default function BillsPage(props: PageProps<"/w/[business]/bills">) {
  return (
    <Suspense fallback={<BillsSkeleton />}>
      <Bills params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
