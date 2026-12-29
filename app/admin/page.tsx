import { ExternalLink, Store } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { storePath } from "@/lib/store-path";
import { formatDate, formatDateTime } from "@/lib/time";
import {
  businessListHref,
  invitationsHref,
  parseBusinessListQuery,
} from "@/modules/admin/list-query";
import { countNewRegistrations } from "@/modules/admin/beta-queries";
import { getAdminOverview, type AdminBusinessRow } from "@/modules/admin/queries";
import { buttonClasses } from "@/ui/button";
import { Card, CardHeader } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { adminTimeZone, adminTitle, loadAdmin, orNotFound } from "./admin";
import { count, ListSkeleton } from "./list-parts";

export const generateMetadata = () => adminTitle("Overview");

const textLink =
  "inline-flex min-h-touch items-center text-body font-medium text-accent underline-offset-4 hover:underline sm:min-h-6";

const businessHref = (row: AdminBusinessRow) => `/admin/businesses/${row.id}`;

/** The end of a list that shows only its first rows. */
function MoreRows({
  shown,
  total,
  href,
  label,
}: {
  shown: number;
  total: number;
  href: string;
  label: string;
}) {
  if (total <= shown) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-border px-5 py-3 sm:px-6">
      <span className="text-body text-text-secondary tabular-nums">
        Showing {count.format(shown)} of {count.format(total)}
      </span>
      <Link href={href} className={textLink}>
        {label}
      </Link>
    </div>
  );
}

function WaitingStores({ rows, total }: { rows: AdminBusinessRow[]; total: number }) {
  return (
    <Card>
      {rows.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No stores waiting"
          description="When a seller asks to open their store, it appears here first."
        />
      ) : (
        <>
          <CardHeader
            title="Stores waiting to open"
            description="Look at each store, then open or decline it. The longest wait is first."
          />
          <ul
            aria-label="Stores waiting to open"
            className="mt-4 divide-y divide-border border-t border-border"
          >
            {rows.map((row) => (
              <li
                key={row.id}
                className="flex flex-col gap-3 px-5 py-4 sm:px-6 lg:flex-row lg:items-center lg:gap-6"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-body font-medium text-text">
                    <bdi>{row.name}</bdi>
                  </span>
                  <span className="truncate text-small text-text-secondary">
                    {row.ownerEmail ? `${row.ownerName} · ${row.ownerEmail}` : "No owner"}
                  </span>
                  <span className="text-small text-text-secondary tabular-nums">
                    {row.storeRequestedAt
                      ? `Asked ${formatDateTime(row.storeRequestedAt, adminTimeZone)} · `
                      : null}
                    {count.format(row.products)} {row.products === 1 ? "product" : "products"}
                  </span>
                </div>
                <div className="flex gap-3">
                  <a
                    href={storePath(row.slug)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClasses({
                      variant: "secondary",
                      className: "max-lg:flex-1",
                    })}
                  >
                    <ExternalLink aria-hidden strokeWidth={1.5} />
                    Preview
                    <span className="sr-only"> {row.name} (opens in a new tab)</span>
                  </a>
                  <Link
                    href={businessHref(row)}
                    className={buttonClasses({
                      variant: "secondary",
                      className: "max-lg:flex-1",
                    })}
                  >
                    Review<span className="sr-only"> {row.name}</span>
                  </Link>
                </div>
              </li>
            ))}
          </ul>
          <MoreRows
            shown={rows.length}
            total={total}
            href={businessListHref({ tab: "waiting", search: "", page: 1 })}
            label="View all waiting"
          />
        </>
      )}
    </Card>
  );
}

function OpenStores({ rows, total }: { rows: AdminBusinessRow[]; total: number }) {
  return (
    <Card>
      {rows.length === 0 ? (
        <EmptyState
          icon={Store}
          title="No open stores yet"
          description="Stores appear here once you open them."
        />
      ) : (
        <>
          <CardHeader title="Open stores" description="Buyers can order here. Newest first." />
          <table className="mt-4 hidden w-full border-t border-border text-left lg:table">
            <caption className="sr-only">Open stores</caption>
            <thead className="border-b border-border text-small text-text-secondary">
              <tr>
                <th scope="col" className="py-3 pr-3 pl-6 font-medium">
                  Business
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Products
                </th>
                <th scope="col" className="px-3 py-3 text-right font-medium">
                  Orders, 30 days
                </th>
                <th scope="col" className="py-3 pr-6 pl-3 text-right font-medium">
                  Created
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border text-body">
              {rows.map((row) => (
                <tr key={row.id} className="h-14">
                  <td className="max-w-xs py-2 pr-3 pl-6">
                    <Link
                      href={businessHref(row)}
                      className="block truncate font-medium text-accent underline-offset-4 hover:underline"
                    >
                      <bdi>{row.name}</bdi>
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {count.format(row.products)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {count.format(row.recentOrders)}
                  </td>
                  <td className="py-2 pr-6 pl-3 text-right whitespace-nowrap text-text-secondary tabular-nums">
                    {formatDate(row.createdAt, adminTimeZone)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul
            aria-label="Open stores"
            className="mt-4 divide-y divide-border border-t border-border lg:hidden"
          >
            {rows.map((row) => (
              <li key={row.id}>
                <Link
                  href={businessHref(row)}
                  className="flex flex-col gap-1 px-5 py-3 hover:bg-bg sm:px-6"
                >
                  <span className="truncate text-body font-medium text-text">
                    <bdi>{row.name}</bdi>
                  </span>
                  <span className="text-small text-text-secondary tabular-nums">
                    {count.format(row.products)} {row.products === 1 ? "product" : "products"} ·{" "}
                    {count.format(row.recentOrders)} {row.recentOrders === 1 ? "order" : "orders"}{" "}
                    in 30 days
                  </span>
                  <span className="text-small text-text-secondary">
                    Created {formatDate(row.createdAt, adminTimeZone)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <MoreRows
            shown={rows.length}
            total={total}
            href={businessListHref({ tab: "active", search: "", page: 1 })}
            label="View active businesses"
          />
        </>
      )}
    </Card>
  );
}

async function Overview({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  const params = await searchParams;
  const session = await loadAdmin();
  // The list of businesses lived here before; saved links to it still work.
  if (params.status !== undefined || params.q !== undefined || params.page !== undefined) {
    redirect(businessListHref(parseBusinessListQuery(params)));
  }
  const [{ waiting, open, unusedInvitations }, newRegistrations] = await Promise.all([
    orNotFound(getAdminOverview(session)),
    orNotFound(countNewRegistrations(session)),
  ]);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Overview</h1>
        <p className="max-w-prose text-body text-text-secondary">
          What needs you, and how the stores are doing.
        </p>
      </div>
      <Card className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-4 sm:px-6">
        <p className="text-body text-text tabular-nums">
          {newRegistrations === 0
            ? "No new beta registrations"
            : `${count.format(newRegistrations)} new beta ${newRegistrations === 1 ? "registration" : "registrations"}`}
        </p>
        <Link href="/admin/registrations" className={textLink}>
          View registrations
        </Link>
      </Card>
      <WaitingStores {...waiting} />
      <OpenStores {...open} />
      <Card className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-4 sm:px-6">
        <p className="text-body text-text tabular-nums">
          {unusedInvitations === 0
            ? "No unused invitations"
            : `${count.format(unusedInvitations)} ${unusedInvitations === 1 ? "invitation" : "invitations"} not used yet`}
        </p>
        <Link href={invitationsHref(1)} className={textLink}>
          View invitations
        </Link>
      </Card>
    </div>
  );
}

export default function AdminOverviewPage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Overview searchParams={searchParams} />
    </Suspense>
  );
}
