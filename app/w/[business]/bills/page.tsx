import { ReceiptText } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/time";
import { listBills, type BillListRow } from "@/modules/billing/bills-list";
import {
  billListHref,
  billsPerPage,
  billTabs,
  maxBillSearch,
  parseBillListQuery,
  type BillTab,
} from "@/modules/billing/list-query";
import { paymentStatusLabels } from "@/modules/billing/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Page, PageHeader, PageSkeleton } from "@/ui/page";
import { Pager } from "@/ui/pager";
import { ListSearch } from "@/ui/list-search";
import { TabNav } from "@/ui/tab-nav";
import { RowList, rowLinkClasses, Table, TableBody, TableHead, TableRow, Td, Th } from "@/ui/table";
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
      <Table caption="Bills">
        <TableHead>
          <Th>Bill</Th>
          {/* The bill itself links to its order, so small screens leave this column out. */}
          <Th className="hidden xl:table-cell">Order</Th>
          <Th>Customer</Th>
          <Th>Issued</Th>
          <Th numeric>Total</Th>
          <Th numeric>Balance</Th>
          <Th>Status</Th>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id}>
              <Td>
                <Link
                  href={`${base}/${row.id}`}
                  aria-label={`Open bill ${row.number}`}
                  className="font-mono font-medium whitespace-nowrap text-accent underline-offset-4 hover:underline"
                >
                  {row.number}
                </Link>
              </Td>
              <Td className="hidden xl:table-cell">
                <Link
                  href={`${ordersBase}?order=${row.orderId}`}
                  aria-label={`Open order ${row.orderNumber}`}
                  className="font-mono whitespace-nowrap text-text-secondary underline-offset-4 hover:underline"
                >
                  {row.orderNumber}
                </Link>
              </Td>
              <Td className="w-full max-w-0 xl:w-auto xl:max-w-xs">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-text">{row.customerName}</span>
                  {row.shopName ? (
                    <span className="truncate text-small text-text-secondary">{row.shopName}</span>
                  ) : null}
                </span>
              </Td>
              <Td className="whitespace-nowrap text-text-secondary">
                {formatDate(row.issuedAt, timeZone)}
              </Td>
              <Td numeric className="font-medium">
                {formatMoney(row.total)}
              </Td>
              <Td numeric>{formatMoney(row.balance)}</Td>
              <Td>
                <Status row={row} />
              </Td>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <RowList>
        {rows.map((row) => (
          <li key={row.id}>
            <Link href={`${base}/${row.id}`} className={rowLinkClasses}>
              <span className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-body text-text">{row.customerName}</span>
                <span className="flex flex-wrap gap-x-1 text-small text-text-secondary">
                  <span>
                    <span className="font-mono">{row.number}</span> ·
                  </span>
                  <span className="whitespace-nowrap">{formatDate(row.issuedAt, timeZone)}</span>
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
      </RowList>
    </>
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
  return (
    <Page>
      <PageHeader title="Bills" description="Bills you issued from orders, newest first." />
      <TabNav
        label="Payment status"
        tabs={billTabs.map((tab) => ({
          label: tabLabels[tab],
          href: `${base}${billListHref({ ...query, tab, page: 1 })}`,
          active: tab === query.tab,
          count: counts[tab],
        }))}
      />
      <ListSearch
        label="Search bills"
        action={base}
        hidden={query.tab !== "unpaid" ? { status: query.tab } : undefined}
        defaultValue={query.search}
        maxLength={maxBillSearch}
        placeholder="Bill, order number or customer"
        clearHref={
          query.search && rows.length > 0
            ? `${base}${billListHref({ ...query, search: "", page: 1 })}`
            : null
        }
      />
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
            <Pager
              page={query.page}
              pageSize={billsPerPage}
              shown={rows.length}
              total={total}
              one="bill"
              many="bills"
              hrefFor={(page) => `${base}${billListHref({ ...query, page })}`}
            />
          </>
        )}
      </Card>
    </Page>
  );
}

function BillsSkeleton() {
  return <PageSkeleton label="Loading bills" tabs filters />;
}

export default function BillsPage(props: PageProps<"/w/[business]/bills">) {
  return (
    <Suspense fallback={<BillsSkeleton />}>
      <Bills params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
