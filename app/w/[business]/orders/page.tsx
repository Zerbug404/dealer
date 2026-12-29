import {
  balanceOf,
  billLabelWords,
  formatBillNumber,
  paymentStatusLabels,
} from "@/modules/billing/rules";
import { Building2, ClipboardList, User } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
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
import { Page, PageHeader, PageSkeleton } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { ListSearch } from "@/ui/list-search";
import { TabNav } from "@/ui/tab-nav";
import { RowList, rowLinkClasses, Table, TableBody, TableHead, TableRow, Td, Th } from "@/ui/table";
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
      <Table caption="Orders">
        <TableHead>
          <Th>Order</Th>
          <Th>Customer</Th>
          <Th>Placed</Th>
          <Th numeric>Products</Th>
          <Th numeric>Total</Th>
          <Th>Status</Th>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <Td>
                <Link
                  href={open(row.id)}
                  scroll={false}
                  aria-label={`Open order ${row.number}`}
                  className="inline-flex min-h-touch items-center font-mono font-medium whitespace-nowrap text-accent underline-offset-4 hover:underline sm:min-h-0"
                >
                  {row.number}
                </Link>
              </Td>
              <Td className="w-full max-w-0 xl:w-auto xl:max-w-xs">
                <Customer row={row} />
              </Td>
              <Td className="whitespace-nowrap text-text-secondary">
                {formatDateTime(row.submittedAt, timeZone)}
              </Td>
              <Td numeric>{row.itemCount}</Td>
              <Td numeric className="font-medium">
                {formatMoney(row.total)}
              </Td>
              <Td>
                <OrderStatusBadge status={row.status} />
              </Td>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <RowList>
        {rows.map((row) => (
          <li key={row.id}>
            <Link href={open(row.id)} scroll={false} className={rowLinkClasses}>
              <span className="flex min-w-0 flex-col gap-1">
                <Customer row={row} />
                <span className="flex flex-wrap gap-x-1 text-small text-text-secondary">
                  <span>
                    <span className="font-mono">{row.number}</span> ·
                  </span>
                  <span className="whitespace-nowrap">
                    {formatDateTime(row.submittedAt, timeZone)}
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
      </RowList>
    </>
  );
}

/** Its label stays visible: an empty date box does not say which end it is. */
function DateFilter({
  id,
  name,
  label,
  value,
}: {
  id: string;
  name: string;
  label: string;
  value: string | null;
}) {
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
      <label htmlFor={id} className="text-body font-medium text-text">
        {label}
      </label>
      <Input id={id} name={name} type="date" defaultValue={value ?? ""} />
    </div>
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
  const tabLabel = tabs.find((tab) => tab.key === query.tab)!.label.toLowerCase();
  const orderId = typeof raw.order === "string" ? raw.order : null;
  return (
    <Page>
      <PageHeader
        title="Orders"
        description="Orders from your store, newest first."
        actions={
          counts[query.tab] > 0 ? (
            <ExportOrdersButton
              slug={business.slug}
              filters={{
                status: query.tab,
                ...(query.search ? { q: query.search } : {}),
                ...(query.from ? { from: query.from } : {}),
                ...(query.to ? { to: query.to } : {}),
              }}
            />
          ) : null
        }
      />
      <TabNav
        label="Order status"
        tabs={tabs.map((tab) => ({
          label: tab.label,
          href: `${base}${orderListHref({ ...query, tab: tab.key, page: 1 })}`,
          active: tab.key === query.tab,
          count: counts[tab.key],
        }))}
      />
      <ListSearch
        label="Search orders"
        action={base}
        hidden={query.tab !== "pending" ? { status: query.tab } : undefined}
        defaultValue={query.search}
        maxLength={100}
        placeholder="Number, name or phone"
        clearHref={
          filtered && rows.length > 0
            ? `${base}${orderListHref({ ...query, search: "", from: null, to: null, page: 1 })}`
            : null
        }
      >
        <div className="grid grid-cols-2 gap-3 sm:flex">
          <DateFilter id="orders-from" name="from" label="From" value={query.from} />
          <DateFilter id="orders-to" name="to" label="To" value={query.to} />
        </div>
      </ListSearch>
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
            <Pager
              page={query.page}
              pageSize={ordersPerPage}
              shown={rows.length}
              total={total}
              one="order"
              many="orders"
              hrefFor={(page) => `${base}${orderListHref({ ...query, page })}`}
            />
          </>
        )}
      </Card>
    </Page>
  );
}

function OrdersSkeleton() {
  return <PageSkeleton label="Loading orders" action tabs filters />;
}

export default function OrdersPage(props: PageProps<"/w/[business]/orders">) {
  return (
    <Suspense fallback={<OrdersSkeleton />}>
      <Orders params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
