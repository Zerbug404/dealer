import {
  balanceOf,
  billLabelWords,
  formatBillNumber,
  paymentStatusLabels,
} from "@/modules/billing/rules";
import { Building2, ChevronLeft, ChevronRight, ClipboardList, Search, User } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import {
  orderListHref,
  ordersPerPage,
  parseOrderListQuery,
  type OrderListQuery,
  type OrderTab,
} from "@/modules/orders/list-query";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { listMembers } from "@/modules/accounts/team";
import { billForOrder } from "@/modules/billing/bills";
import { getBillingSettings } from "@/modules/billing/settings";
import { listOrderCustomers } from "@/modules/orders/order-customers";
import { getOrderDetail, type OrderDetail } from "@/modules/orders/order-detail";
import { listOrders, type OrderListRow } from "@/modules/orders/orders-list";
import { orderStatusLabels } from "@/modules/orders/rules";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Input } from "@/ui/input";
import { Skeleton } from "@/ui/skeleton";
import { OrderStatusBadge } from "../../../order-status-badge";
import { loadSellerWorkspace } from "../workspace";
import { ExportOrdersButton } from "./export-button";
import {
  OrderPanel,
  OrderPanelBoundary,
  OrderPanelNotFound,
  OrderPanelSkeleton,
  type PanelActivity,
  type PanelOrder,
} from "./order-panel";

// Orders (docs/specs/M4-orders.md, ticket 7): the seller's inbox, by status, with
// search, dates and CSV export. Owners and staff both work orders.

export const metadata: Metadata = { title: "Orders · DEALER" };

const tabs: { key: OrderTab; label: string }[] = [
  { key: "pending", label: orderStatusLabels.pending },
  { key: "confirmed", label: orderStatusLabels.confirmed },
  { key: "completed", label: orderStatusLabels.completed },
  { key: "declined", label: orderStatusLabels.declined },
  { key: "cancelled", label: orderStatusLabels.cancelled },
  { key: "all", label: "All" },
];

const count = new Intl.NumberFormat("en-US");

const emptyText: Record<OrderTab, string> = {
  pending: "New orders from your store appear here first.",
  confirmed: "Orders you confirm appear here until you complete them.",
  completed: "Orders you complete appear here.",
  declined: "Orders you decline appear here.",
  cancelled: "Orders you cancel appear here.",
  all: "Orders from your store appear here.",
};

function changeText(details: Record<string, unknown>): string | null {
  const parts: string[] = [];
  const changed = Array.isArray(details.changed) ? details.changed : [];
  for (const item of changed as { product?: string; from?: number; to?: number }[]) {
    parts.push(`${item.product ?? "Item"}: ${item.from} to ${item.to}`);
  }
  const removed = Array.isArray(details.removed) ? details.removed : [];
  for (const item of removed as { product?: string }[]) {
    parts.push(`Removed ${item.product ?? "an item"}`);
  }
  const hidden =
    Math.max(0, Number(details.changedCount ?? changed.length) - changed.length) +
    Math.max(0, Number(details.removedCount ?? removed.length) - removed.length);
  if (hidden > 0) parts.push(hidden === 1 ? "1 more change" : `${hidden} more changes`);
  const discount = details.discount as { to?: number } | undefined;
  if (discount && typeof discount.to === "number") {
    parts.push(discount.to === 0 ? "Discount removed" : `Discount ${formatMoney(discount.to)}`);
  }
  if (typeof details.total === "number") parts.push(`New total ${formatMoney(details.total)}`);
  return parts.length > 0 ? parts.join("\n") : null;
}

function activityEntries(
  order: OrderDetail,
  names: Map<string, string>,
  timeZone: string,
): PanelActivity[] {
  return order.activity.map((entry) => {
    const who = entry.actorUserId ? (names.get(entry.actorUserId) ?? "A former member") : null;
    const by = who ? ` by ${who}` : "";
    const details = entry.details ?? {};
    const reason = typeof details.reason === "string" ? details.reason : null;
    const when = formatDateTime(entry.createdAt, timeZone);
    switch (entry.kind) {
      case "created":
        return { id: entry.id, text: `Placed by ${order.customerName}`, detail: null, when };
      case "confirmed":
        return { id: entry.id, text: `Confirmed${by}`, detail: null, when };
      case "completed":
        return { id: entry.id, text: `Completed${by}`, detail: null, when };
      case "declined":
        return { id: entry.id, text: `Declined${by}`, detail: reason, when };
      case "cancelled":
        return { id: entry.id, text: `Cancelled${by}`, detail: reason, when };
      case "edited":
        return { id: entry.id, text: `Edited${by}`, detail: changeText(details), when };
      case "discount": {
        const to = typeof details.to === "number" ? details.to : 0;
        return {
          id: entry.id,
          text: to === 0 ? `Discount removed${by}` : `Discount of ${formatMoney(to)} set${by}`,
          detail: null,
          when,
        };
      }
      case "note":
        return {
          id: entry.id,
          text: `Note${by}`,
          detail: typeof details.text === "string" ? details.text : null,
          when,
        };
      case "shared":
        return { id: entry.id, text: `Sent on WhatsApp${by}`, detail: null, when };
      case "bill": {
        const number =
          typeof details.prefix === "string" && typeof details.number === "number"
            ? ` ${formatBillNumber(details.prefix, details.number)}`
            : "";
        return { id: entry.id, text: `Bill${number} issued${by}`, detail: null, when };
      }
      case "payment":
      case "payment_voided": {
        const amount =
          typeof details.amount === "number" ? ` of ${formatMoney(details.amount)}` : "";
        const verb = entry.kind === "payment" ? "recorded" : "voided";
        return { id: entry.id, text: `Payment${amount} ${verb}${by}`, detail: reason, when };
      }
      case "customer_deleted":
        return { id: entry.id, text: `Customer details deleted${by}`, detail: null, when };
      case "link_replaced":
        return { id: entry.id, text: `Order link replaced${by}`, detail: null, when };
    }
  });
}

/** The panel for the order in the URL, or nothing when it is not this business's. */
async function Panel({
  businessId,
  userId,
  isOwner,
  slug,
  orderId,
  timeZone,
  closeHref,
}: {
  businessId: string;
  userId: string;
  isOwner: boolean;
  slug: string;
  orderId: string;
  timeZone: string;
  closeHref: string;
}) {
  const [order, members, bill, billing] = await Promise.all([
    getOrderDetail(businessId, userId, orderId),
    listMembers(businessId, userId),
    billForOrder(businessId, userId, orderId),
    getBillingSettings(businessId, userId),
  ]);
  if (!order) return <OrderPanelNotFound closeHref={closeHref} />;
  // Only an owner may delete a guest's details, and only while there are some.
  const [guest] =
    isOwner && order.source === "guest" && order.customerPhone
      ? await listOrderCustomers(businessId, userId, {
          guestsOnly: true,
          phone: order.customerPhone,
          limit: 1,
        })
      : [];
  const names = new Map(members.map((member) => [member.userId, member.name]));
  const panel: PanelOrder = {
    id: order.id,
    number: order.number,
    status: order.status,
    version: order.updatedAt.toISOString(),
    placed: formatDateTime(order.submittedAt, timeZone),
    source: order.source,
    approvedBuyer: order.trade,
    guest: guest ? { orders: guest.orders, openOrders: guest.openOrders } : null,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    customerWhatsapp: order.customerPhone ? formatWhatsapp(`+${order.customerPhone}`) : null,
    shopName: order.shopName,
    method: order.method,
    address: order.address,
    note: order.note,
    priceListName: order.priceListName,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    discount: order.discount,
    total: order.total,
    reason:
      order.status === "declined"
        ? order.declineReason
        : order.status === "cancelled"
          ? order.cancelReason
          : null,
    lines: order.lines,
    activity: activityEntries(order, names, timeZone),
    bill: bill
      ? {
          id: bill.id,
          number: bill.number,
          status: paymentStatusLabels[bill.paymentStatus],
          voided: bill.voided,
          balance: balanceOf(bill.paidTotal, bill.total),
        }
      : null,
    // A bill keeps the name it was issued with; a new one uses the current setting.
    billName: billLabelWords[bill?.label ?? billing.invoiceLabel],
  };
  return <OrderPanel key={order.id} slug={slug} order={panel} closeHref={closeHref} />;
}

function Customer({ row }: { row: OrderListRow }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="truncate text-text">{row.customerName}</span>
      <span className="flex items-center gap-2 text-small text-text-secondary">
        {row.shopName ? <span className="truncate">{row.shopName} ·</span> : null}
        <span className="flex shrink-0 items-center gap-1">
          {row.source === "business" ? (
            <Building2 aria-hidden className="size-4" strokeWidth={1.5} />
          ) : (
            <User aria-hidden className="size-4" strokeWidth={1.5} />
          )}
          {row.source === "business" ? "Business" : "Guest"}
        </span>
      </span>
    </span>
  );
}

function OrderTable({
  rows,
  timeZone,
  base,
  query,
}: {
  rows: OrderListRow[];
  timeZone: string;
  base: string;
  query: OrderListQuery;
}) {
  const open = (id: string) => {
    const href = orderListHref(query);
    return `${base}${href}${href ? "&" : "?"}order=${id}`;
  };
  return (
    <>
      <table className="hidden w-full text-left lg:table">
        <caption className="sr-only">Orders</caption>
        <thead className="border-b border-border bg-surface text-small font-medium text-text-secondary">
          <tr>
            <th scope="col" className="py-3 pr-3 pl-5 font-medium">
              Order
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Customer
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Placed
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Products
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Total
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
                  href={open(row.id)}
                  scroll={false}
                  aria-label={`Open order ${row.number}`}
                  className="inline-flex min-h-touch items-center font-mono font-medium text-accent underline-offset-4 hover:underline sm:min-h-0"
                >
                  {row.number}
                </Link>
              </td>
              <td className="max-w-xs px-3 py-2">
                <Customer row={row} />
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-text-secondary">
                {formatDateTime(row.submittedAt, timeZone)}
              </td>
              <td className="px-3 py-2 text-right text-text tabular-nums">{row.itemCount}</td>
              <td className="px-3 py-2 text-right font-medium text-text tabular-nums">
                {formatMoney(row.total)}
              </td>
              <td className="py-2 pr-5 pl-3">
                <OrderStatusBadge status={row.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-border lg:hidden">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              href={open(row.id)}
              scroll={false}
              className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-bg"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <Customer row={row} />
                <span className="flex flex-wrap gap-x-1 text-small text-text-secondary">
                  <span className="font-mono">{row.number}</span>
                  <span className="whitespace-nowrap">
                    · {formatDateTime(row.submittedAt, timeZone)}
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-body font-medium text-text tabular-nums">
                  {formatMoney(row.total)}
                </span>
                <OrderStatusBadge status={row.status} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function Filters({
  query,
  base,
  showClear,
}: {
  query: OrderListQuery;
  base: string;
  showClear: boolean;
}) {
  const filtered = showClear && Boolean(query.search || query.from || query.to);
  return (
    <form
      action={base}
      method="get"
      role="search"
      aria-label="Search orders"
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end"
    >
      {query.tab !== "pending" ? <input type="hidden" name="status" value={query.tab} /> : null}
      <div className="flex flex-col gap-2 sm:w-72">
        <label htmlFor="orders-q" className="text-body font-medium text-text">
          Search
        </label>
        <Input
          id="orders-q"
          name="q"
          type="search"
          defaultValue={query.search}
          maxLength={100}
          placeholder="Number, name or phone"
        />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:flex">
        <div className="flex flex-col gap-2">
          <label htmlFor="orders-from" className="text-body font-medium text-text">
            From
          </label>
          <Input id="orders-from" name="from" type="date" defaultValue={query.from ?? ""} />
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="orders-to" className="text-body font-medium text-text">
            To
          </label>
          <Input id="orders-to" name="to" type="date" defaultValue={query.to ?? ""} />
        </div>
      </div>
      <div className="flex gap-2">
        <button type="submit" className={buttonClasses({ variant: "secondary" })}>
          <Search aria-hidden strokeWidth={1.5} />
          Search
        </button>
        {filtered ? (
          <Link
            href={`${base}${orderListHref({ ...query, search: "", from: null, to: null, page: 1 })}`}
            className={buttonClasses({ variant: "ghost" })}
          >
            Clear
          </Link>
        ) : null}
      </div>
    </form>
  );
}

function PageLink({
  base,
  query,
  direction,
}: {
  base: string;
  query: OrderListQuery;
  direction: "previous" | "next";
}) {
  const Icon = direction === "next" ? ChevronRight : ChevronLeft;
  const page = query.page + (direction === "next" ? 1 : -1);
  return (
    <Link
      href={`${base}${orderListHref({ ...query, page })}`}
      aria-label={direction === "next" ? "Next page" : "Previous page"}
      className={buttonClasses({ variant: "secondary", className: "w-touch px-0 sm:w-10" })}
    >
      <Icon aria-hidden strokeWidth={1.5} />
    </Link>
  );
}

async function Orders({
  params,
  searchParams,
}: {
  params: PageProps<"/w/[business]/orders">["params"];
  searchParams: PageProps<"/w/[business]/orders">["searchParams"];
}) {
  const [{ business: slug }, raw] = await Promise.all([params, searchParams]);
  const { business, user, role } = await loadSellerWorkspace(slug);
  const query = parseOrderListQuery(raw);
  const { rows, total, counts } = await listOrders(business.id, user.id, query, business.timeZone);
  const base = `/w/${business.slug}/orders`;
  const filtered = Boolean(query.search || query.from || query.to);
  const pages = Math.max(1, Math.ceil(total / ordersPerPage));
  const first = (query.page - 1) * ordersPerPage + 1;
  const tabLabel = tabs.find((tab) => tab.key === query.tab)!.label.toLowerCase();
  const orderId = typeof raw.order === "string" ? raw.order : null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-title font-semibold text-text">Orders</h1>
          <p className="max-w-prose text-body text-text-secondary">
            Orders from your store, newest first.
          </p>
        </div>
        {counts[query.tab] > 0 ? (
          <ExportOrdersButton
            slug={business.slug}
            filters={{
              status: query.tab,
              ...(query.search ? { q: query.search } : {}),
              ...(query.from ? { from: query.from } : {}),
              ...(query.to ? { to: query.to } : {}),
            }}
          />
        ) : null}
      </div>
      <nav aria-label="Order status">
        <ul className="-m-1 flex gap-2 overflow-x-auto p-1">
          {tabs.map((tab) => {
            const active = tab.key === query.tab;
            return (
              <li key={tab.key} className="shrink-0">
                <Link
                  href={`${base}${orderListHref({ ...query, tab: tab.key, page: 1 })}`}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex h-touch items-center gap-2 rounded-md border px-4 text-body font-medium",
                    active
                      ? "border-brand-600 bg-brand-50 text-brand-700"
                      : "border-border bg-surface text-text hover:bg-bg",
                  )}
                >
                  {tab.label}
                  <span
                    className={cn(
                      "tabular-nums",
                      active ? "text-brand-700" : "text-text-secondary",
                    )}
                  >
                    {count.format(counts[tab.key])}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <Filters query={query} base={base} showClear={rows.length > 0} />
      {orderId ? (
        <OrderPanelBoundary key={orderId} closeHref={`${base}${orderListHref(query)}`}>
          <Suspense fallback={<OrderPanelSkeleton closeHref={`${base}${orderListHref(query)}`} />}>
            <Panel
              businessId={business.id}
              userId={user.id}
              isOwner={role === "owner"}
              slug={business.slug}
              orderId={orderId}
              timeZone={business.timeZone}
              closeHref={`${base}${orderListHref(query)}`}
            />
          </Suspense>
        </OrderPanelBoundary>
      ) : null}
      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          filtered ? (
            <EmptyState
              icon={ClipboardList}
              title="No orders match"
              description="Try another search or other dates."
              action={
                <Link
                  href={`${base}${orderListHref({ ...query, search: "", from: null, to: null, page: 1 })}`}
                  className={buttonClasses({ variant: "secondary" })}
                >
                  Clear search
                </Link>
              }
            />
          ) : query.page > 1 && total > 0 ? (
            <EmptyState
              icon={ClipboardList}
              title="No orders on this page"
              description="Go back to the first page to see your orders."
              action={
                <Link
                  href={`${base}${orderListHref({ ...query, page: 1 })}`}
                  className={buttonClasses({ variant: "secondary" })}
                >
                  Go to first page
                </Link>
              }
            />
          ) : (
            <EmptyState
              icon={ClipboardList}
              title={`No ${tabLabel === "all" ? "" : `${tabLabel} `}orders`}
              description={emptyText[query.tab]}
            />
          )
        ) : (
          <>
            <OrderTable rows={rows} timeZone={business.timeZone} base={base} query={query} />
            <div className="flex min-h-touch items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
              <span className="mr-auto text-body text-text-secondary tabular-nums">
                Showing {count.format(first)}–{count.format(first + rows.length - 1)} of{" "}
                {count.format(total)} {total === 1 ? "order" : "orders"}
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

function OrdersSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true" aria-label="Loading orders">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>
      <div className="-m-1 flex gap-2 overflow-hidden p-1">
        {tabs.map((tab) => (
          <Skeleton key={tab.key} className="h-touch w-24 rounded-md" />
        ))}
      </div>
      <Skeleton className="h-touch w-full max-w-xl rounded-md" />
      <div className="flex flex-col gap-2">
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
    </div>
  );
}

export default function OrdersPage(props: PageProps<"/w/[business]/orders">) {
  return (
    <Suspense fallback={<OrdersSkeleton />}>
      <Orders params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
