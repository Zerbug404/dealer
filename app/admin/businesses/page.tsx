import { Building2, Search } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/time";
import {
  businessListHref,
  businessTabs,
  maxAdminSearch,
  parseBusinessListQuery,
  type BusinessTab,
} from "@/modules/admin/list-query";
import { listBusinesses, type AdminBusinessRow } from "@/modules/admin/queries";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Input } from "@/ui/input";
import { adminTimeZone, adminTitle, loadAdmin, orNotFound } from "../admin";
import {
  count,
  ListSkeleton,
  Pager,
  StatusBadge,
  storeAddress,
  StoreStateBadge,
} from "../list-parts";

export const generateMetadata = () => adminTitle("Businesses");

const tabLabels: Record<BusinessTab, string> = {
  active: "Active",
  waiting: "Waiting",
  suspended: "Suspended",
  all: "All",
};

const noBusinesses = {
  title: "No businesses yet",
  description: "A business appears here as soon as someone creates one.",
};
const emptyTabs: Record<BusinessTab, { title: string; description: string }> = {
  active: noBusinesses,
  all: noBusinesses,
  waiting: {
    title: "No stores waiting",
    description: "Stores whose owner asks to open appear here, longest wait first.",
  },
  suspended: {
    title: "No suspended businesses",
    description: "Businesses you suspend appear here.",
  },
};

/** The date that matters: when a waiting store asked, otherwise when the business began. */
function rowDate(row: AdminBusinessRow, waiting: boolean) {
  return formatDate((waiting && row.storeRequestedAt) || row.createdAt, adminTimeZone);
}

function BusinessTable({ rows, waiting }: { rows: AdminBusinessRow[]; waiting: boolean }) {
  const cell = "px-3 py-2";
  return (
    <>
      <table className="hidden w-full text-left lg:table">
        <caption className="sr-only">Businesses</caption>
        <thead className="border-b border-border text-small text-text-secondary">
          <tr>
            <th scope="col" className="py-3 pr-3 pl-5 font-medium">
              Business
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Owner
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              {waiting ? "Asked to open" : "Created"}
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Products
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Orders, 30 days
            </th>
            <th scope="col" className="py-3 pr-5 pl-3 font-medium">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border text-body">
          {rows.map((row) => (
            <tr key={row.id} className="h-16">
              <td className="max-w-xs py-2 pr-3 pl-5">
                <Link
                  href={`/admin/businesses/${row.id}`}
                  className="block truncate font-medium text-accent underline-offset-4 hover:underline"
                >
                  <bdi>{row.name}</bdi>
                </Link>
                <span className="block truncate text-small text-text-secondary">
                  {storeAddress(row.slug, row.storeState)}
                </span>
              </td>
              <td className={cn(cell, "max-w-xs")}>
                <span className="block truncate text-text">{row.ownerName ?? "No owner"}</span>
                <span className="block truncate text-small text-text-secondary">
                  {row.ownerEmail}
                </span>
              </td>
              <td className={cn(cell, "whitespace-nowrap text-text-secondary")}>
                {rowDate(row, waiting)}
              </td>
              <td className={cn(cell, "text-right tabular-nums")}>{count.format(row.products)}</td>
              <td className={cn(cell, "text-right tabular-nums")}>
                {count.format(row.recentOrders)}
              </td>
              <td className="py-2 pr-5 pl-3">
                <span className="flex flex-wrap gap-1">
                  <StatusBadge status={row.status} />
                  <StoreStateBadge state={row.storeState} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-border lg:hidden">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              href={`/admin/businesses/${row.id}`}
              className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-bg"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="truncate text-body font-medium text-text">
                  <bdi>{row.name}</bdi>
                </span>
                <span className="truncate text-small text-text-secondary">
                  {storeAddress(row.slug, row.storeState)}
                </span>
                <span className="truncate text-small text-text-secondary">
                  {row.ownerEmail ? `${row.ownerName} · ${row.ownerEmail}` : "No owner"}
                </span>
                <span className="text-small text-text-secondary">
                  {waiting ? "Asked to open" : "Created"} {rowDate(row, waiting)}
                </span>
                <span className="text-small text-text-secondary tabular-nums">
                  {count.format(row.products)} {row.products === 1 ? "product" : "products"} ·{" "}
                  {count.format(row.recentOrders)} {row.recentOrders === 1 ? "order" : "orders"} in
                  30 days
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <StatusBadge status={row.status} />
                <StoreStateBadge state={row.storeState} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

async function Businesses({ searchParams }: Pick<PageProps<"/admin/businesses">, "searchParams">) {
  const query = parseBusinessListQuery(await searchParams);
  const session = await loadAdmin();
  const { rows, counts } = await orNotFound(
    listBusinesses(session, {
      search: query.search,
      status: query.tab === "all" ? null : query.tab,
      page: query.page,
    }),
  );
  const totals = { ...counts, all: counts.active + counts.suspended };
  const total = totals[query.tab];
  const cleared = businessListHref({ ...query, search: "", page: 1 });
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Businesses</h1>
        <p className="max-w-prose text-body text-text-secondary">
          Find a business, or open the stores that wait for you.
        </p>
      </div>
      <nav aria-label="Status">
        <ul className="-m-1 flex gap-2 overflow-x-auto p-1">
          {businessTabs.map((tab) => {
            const active = tab === query.tab;
            return (
              <li key={tab} className="shrink-0">
                <Link
                  href={businessListHref({ ...query, tab, page: 1 })}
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
                    {count.format(totals[tab])}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <form
        action="/admin/businesses"
        method="get"
        role="search"
        aria-label="Search businesses"
        className="flex flex-col gap-3 sm:flex-row sm:items-end"
      >
        {query.tab !== "active" ? <input type="hidden" name="status" value={query.tab} /> : null}
        <div className="flex flex-col gap-2 sm:w-80">
          <label htmlFor="admin-q" className="text-body font-medium text-text">
            Search
          </label>
          <Input
            key={query.search}
            id="admin-q"
            name="q"
            type="search"
            defaultValue={query.search}
            maxLength={maxAdminSearch}
            placeholder="Name, store address or owner email"
          />
        </div>
        <div className="flex gap-2">
          <button type="submit" className={buttonClasses({ variant: "secondary" })}>
            <Search aria-hidden strokeWidth={1.5} />
            Search
          </button>
          {query.search && rows.length > 0 ? (
            <Link href={cleared} className={buttonClasses({ variant: "ghost" })}>
              Clear
            </Link>
          ) : null}
        </div>
      </form>
      <Card className="overflow-hidden">
        {rows.length > 0 ? (
          <>
            <BusinessTable rows={rows} waiting={query.tab === "waiting"} />
            <Pager
              page={query.page}
              shown={rows.length}
              total={total}
              one="business"
              many="businesses"
              hrefFor={(page) => businessListHref({ ...query, page })}
            />
          </>
        ) : total > 0 ? (
          <EmptyState
            icon={Building2}
            title="No businesses on this page"
            description="Go back to the first page to see them."
            action={
              <Link
                href={businessListHref({ ...query, page: 1 })}
                className={buttonClasses({ variant: "secondary" })}
              >
                Go to first page
              </Link>
            }
          />
        ) : query.search ? (
          <EmptyState
            icon={Building2}
            title="No businesses match"
            description="Try part of the name, the store address or the owner's email, or another tab."
            action={
              <Link href={cleared} className={buttonClasses({ variant: "secondary" })}>
                Clear search
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={Building2}
            title={emptyTabs[query.tab].title}
            description={emptyTabs[query.tab].description}
          />
        )}
      </Card>
    </div>
  );
}

export default function AdminBusinessesPage({ searchParams }: PageProps<"/admin/businesses">) {
  return (
    <Suspense fallback={<ListSkeleton search />}>
      <Businesses searchParams={searchParams} />
    </Suspense>
  );
}
