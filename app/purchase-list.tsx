import { ShoppingBag } from "lucide-react";
import Link from "next/link";
import { formatMoney } from "@/lib/money";
import { formatDateTime } from "@/lib/time";
import { purchasesPageSize, type Purchase } from "@/modules/orders/order-link";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Pager } from "@/ui/pager";
import { RowList, rowLinkClasses, Table, TableBody, TableHead, TableRow, Td, Th } from "@/ui/table";
import { OrderStatusBadge } from "./order-status-badge";

// The list of orders a buyer placed: a business's Purchases and a person's own purchases.
// Each opens the buyer's order page.

/** The page number in the address, or 1 for anything else. */
export function purchasesPageParam(value: string | string[] | undefined): number {
  const page = Number(Array.isArray(value) ? value[0] : value);
  return Number.isInteger(page) && page >= 1 && page <= 2000 ? page : 1;
}

function PurchaseTable({ purchases, timeZone }: { purchases: Purchase[]; timeZone: string }) {
  return (
    <>
      <Table caption="Purchases">
        <TableHead>
          <Th>Order</Th>
          <Th>Store</Th>
          <Th>Placed</Th>
          <Th numeric>Total</Th>
          <Th>Status</Th>
        </TableHead>
        <TableBody>
          {purchases.map((purchase) => (
            <TableRow key={purchase.token}>
              <Td>
                <Link
                  href={`/o/${purchase.token}`}
                  prefetch={false}
                  className="font-mono font-medium text-accent underline-offset-4 hover:underline"
                >
                  {purchase.number}
                </Link>
              </Td>
              <Td>{purchase.storeName}</Td>
              <Td className="text-text-secondary">
                {formatDateTime(purchase.submittedAt, timeZone)}
              </Td>
              <Td numeric>{formatMoney(purchase.total)}</Td>
              <Td>
                <OrderStatusBadge status={purchase.status} />
              </Td>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <RowList>
        {purchases.map((purchase) => (
          <li key={purchase.token}>
            <Link href={`/o/${purchase.token}`} prefetch={false} className={rowLinkClasses}>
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
      </RowList>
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
  return (
    <Card className="overflow-hidden">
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
          <Pager
            page={page}
            pageSize={purchasesPageSize}
            shown={purchases.length}
            total={total}
            one="purchase"
            many="purchases"
            hrefFor={(target) => (target === 1 ? path : `${path}?page=${target}`)}
          />
        </>
      )}
    </Card>
  );
}
