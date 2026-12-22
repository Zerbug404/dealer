import { ChevronLeft, ChevronRight, ShoppingBag } from "lucide-react";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { purchasesPageSize, type Purchase } from "@/modules/orders/order-link";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { OrderStatusBadge } from "./order-status-badge";

// The list of orders a buyer placed: a business's Purchases and a person's own purchases.
// Each opens the buyer's order page.

const count = new Intl.NumberFormat("en-GB");

/** The page number in the address, or 1 for anything else. */
export function purchasesPageParam(value: string | string[] | undefined): number {
  const page = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(page) && page >= 1 && page <= 2000 ? page : 1;
}

function PageLink({
  path,
  page,
  direction,
}: {
  path: string;
  page: number;
  direction: "previous" | "next";
}) {
  const Icon = direction === "next" ? ChevronRight : ChevronLeft;
  const target = direction === "next" ? page + 1 : page - 1;
  return (
    <Link
      href={target === 1 ? path : `${path}?page=${target}`}
      aria-label={direction === "next" ? "Next page" : "Previous page"}
      className={buttonClasses({ variant: "secondary", className: "w-touch px-0 sm:w-10" })}
    >
      <Icon aria-hidden strokeWidth={1.5} />
    </Link>
  );
}

function PurchaseTable({ purchases, timeZone }: { purchases: Purchase[]; timeZone: string }) {
  return (
    <>
      <table className="hidden w-full text-left lg:table">
        <caption className="sr-only">Purchases</caption>
        <thead className="border-b border-border bg-bg text-small font-medium text-text-secondary">
          <tr>
            <th scope="col" className="py-3 pr-3 pl-5 font-medium">
              Order
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Store
            </th>
            <th scope="col" className="px-3 py-3 font-medium">
              Placed
            </th>
            <th scope="col" className="px-3 py-3 text-right font-medium">
              Total
            </th>
            <th scope="col" className="py-3 pr-5 pl-3 font-medium">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border text-body text-text">
          {purchases.map((purchase) => (
            <tr key={purchase.token} className="h-14 hover:bg-bg">
              <td className="py-2 pr-3 pl-5">
                <Link
                  href={`/o/${purchase.token}`}
                  prefetch={false}
                  className="font-mono font-medium text-accent underline-offset-4 hover:underline"
                >
                  {purchase.number}
                </Link>
              </td>
              <td className="px-3 py-2">{purchase.storeName}</td>
              <td className="px-3 py-2 text-text-secondary">
                {formatDateTime(purchase.submittedAt, timeZone)}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{formatMoney(purchase.total)}</td>
              <td className="py-2 pr-5 pl-3">
                <OrderStatusBadge status={purchase.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-border lg:hidden">
        {purchases.map((purchase) => (
          <li key={purchase.token}>
            <Link
              href={`/o/${purchase.token}`}
              prefetch={false}
              className="flex items-start justify-between gap-4 px-4 py-3 hover:bg-bg"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="text-body text-text">{purchase.storeName}</span>
                <span className="text-small text-text-secondary">
                  <span className="font-mono">{purchase.number}</span> ·{" "}
                  <span className="whitespace-nowrap">
                    {formatDateTime(purchase.submittedAt, timeZone)}
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1">
                <span className="text-body font-medium text-text tabular-nums">
                  {formatMoney(purchase.total)}
                </span>
                <OrderStatusBadge status={purchase.status} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** One page of purchases with its empty states and page links. `path` is the list's own page. */
export function PurchaseList({
  purchases,
  total,
  page,
  path,
  timeZone,
  emptyDescription,
}: {
  purchases: Purchase[];
  total: number;
  page: number;
  path: string;
  timeZone: string;
  emptyDescription: string;
}) {
  const pages = Math.max(1, Math.ceil(total / purchasesPageSize));
  const first = (page - 1) * purchasesPageSize + 1;
  return (
    <Card className="max-w-5xl overflow-hidden">
      {purchases.length === 0 ? (
        total === 0 && page === 1 ? (
          <EmptyState icon={ShoppingBag} title="No purchases yet" description={emptyDescription} />
        ) : (
          <EmptyState
            icon={ShoppingBag}
            title="No purchases on this page"
            description="Go back to the first page to see your purchases."
            action={
              <Link href={path} className={buttonClasses({ variant: "secondary" })}>
                Go to first page
              </Link>
            }
          />
        )
      ) : (
        <>
          <PurchaseTable purchases={purchases} timeZone={timeZone} />
          {pages > 1 ? (
            <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
              <span className="mr-auto text-body text-text-secondary tabular-nums">
                {count.format(first)}–{count.format(first + purchases.length - 1)} of{" "}
                {count.format(total)}
              </span>
              {page > 1 ? <PageLink path={path} page={page} direction="previous" /> : null}
              {page < pages ? <PageLink path={path} page={page} direction="next" /> : null}
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
