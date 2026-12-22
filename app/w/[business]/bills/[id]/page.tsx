import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { formatBillMoney } from "@/lib/money";
import { formatDate, isoDate } from "@/lib/time";
import { listMembers } from "@/modules/accounts/team";
import { listPayments } from "@/modules/billing/payments";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { getBill, type Bill } from "@/modules/billing/bills";
import { billLabelWords, balanceOf, paymentStatusLabels } from "@/modules/billing/rules";
import { formatPercentOff } from "@/modules/pricing/rules";
import { getOrderSummary } from "@/modules/orders/order-detail";
import { orderActions } from "@/modules/orders/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { Card, CardBody } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { loadWorkspace } from "../../workspace";
import { BillActions } from "./bill-actions";
import { Payments, type ShownPayment } from "./payments";

export const metadata: Metadata = { title: "Bill · DEALER" };

const statusTones: Record<Bill["paymentStatus"], BadgeTone> = {
  unpaid: "warning",
  part_paid: "neutral",
  paid: "brand",
};

function Party({ title, lines }: { title: string; lines: (string | undefined | null)[] }) {
  const shown = lines.filter((line): line is string => Boolean(line));
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h2 className="text-small font-medium text-text-secondary">{title}</h2>
      {shown.map((line, index) => (
        <p
          key={index}
          className={
            index === 0
              ? "text-body font-semibold text-text"
              : "text-body whitespace-pre-line text-text"
          }
        >
          {line}
        </p>
      ))}
    </div>
  );
}

function Amount({
  label,
  cents,
  currency,
  strong,
  minus,
}: {
  label: string;
  cents: number;
  currency: string;
  strong?: boolean;
  /** Taken off the total (the discount). */
  minus?: boolean;
}) {
  return (
    <div
      className={
        strong
          ? "-mx-3 flex justify-between gap-4 rounded-md bg-brand-50 px-3 py-2 text-body font-semibold text-text"
          : "flex justify-between gap-4 text-body text-text"
      }
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">
        {minus ? "− " : ""}
        {formatBillMoney(cents, currency)}
      </dd>
    </div>
  );
}

async function BillView({ params }: { params: PageProps<"/w/[business]/bills/[id]">["params"] }) {
  const { business: slug, id } = await params;
  const { user, business } = await loadWorkspace(slug);
  const bill = await getBill(business.id, user.id, id);
  if (!bill) notFound();
  const [order, payments, members] = await Promise.all([
    getOrderSummary(business.id, user.id, bill.orderId),
    listPayments(business.id, user.id, bill.id),
    listMembers(business.id, user.id),
  ]);
  const names = new Map(members.map((member) => [member.userId, member.name]));
  const nameOf = (id: string | null) => (id ? names.get(id) : undefined) ?? "a former member";
  const shown: ShownPayment[] = payments.map((payment) => ({
    id: payment.id,
    amount: payment.amount,
    method: payment.method,
    paidOn: payment.paidOn,
    reference: payment.reference,
    recordedBy: nameOf(payment.recordedBy),
    voided:
      payment.voidedAt && payment.voidReason
        ? { by: nameOf(payment.voidedBy), reason: payment.voidReason }
        : null,
  }));
  // Payment dates are calendar dates: shown as stored, not moved by a time zone.
  const dates = Object.fromEntries(
    payments.map((payment) => [
      payment.paidOn,
      formatDate(new Date(`${payment.paidOn}T00:00:00Z`), "UTC"),
    ]),
  );
  const name = billLabelWords[bill.label];
  const balance = balanceOf(bill.paidTotal, bill.total);
  const canShare = !bill.voided && order !== null && orderActions(order.status).includes("share");
  const seller = bill.seller;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 print:hidden">
        {order ? (
          <Link
            href={`/w/${business.slug}/orders?order=${order.id}`}
            className="inline-flex min-h-touch items-center gap-2 self-start text-body text-text-secondary hover:text-text sm:min-h-0"
          >
            <ArrowLeft aria-hidden className="size-4" strokeWidth={1.5} />
            Order <span className="font-mono">{order.number}</span>
          </Link>
        ) : null}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-title font-semibold text-text">
              {name.title} <span className="font-mono">{bill.number}</span>
            </h1>
            {bill.voided ? (
              <Badge tone="outline">Void</Badge>
            ) : (
              <Badge tone={statusTones[bill.paymentStatus]}>
                {paymentStatusLabels[bill.paymentStatus]}
              </Badge>
            )}
          </div>
          <BillActions
            slug={business.slug}
            billId={bill.id}
            orderId={bill.orderId}
            canShare={canShare}
          />
        </div>
        {bill.voided ? (
          <p className="max-w-4xl rounded-md bg-muted px-4 py-3 text-body text-text">
            This {name.word} is void because its order was cancelled. It keeps its number.
          </p>
        ) : null}
      </div>

      <Card className="max-w-4xl print:max-w-none print:border-0 print:shadow-none">
        <CardBody className="flex flex-col gap-8 print:p-0">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex flex-col gap-1">
              <p className="text-title-sm font-semibold text-text">
                {name.title}
                {bill.voided ? " (void)" : ""}
              </p>
              <p className="font-mono text-body text-text">{bill.number}</p>
            </div>
            <dl className="flex flex-col gap-1 text-body sm:text-right">
              <div className="flex gap-2 sm:justify-end">
                <dt className="text-text-secondary">Issued</dt>
                <dd className="text-text">{formatDate(bill.issuedAt, business.timeZone)}</dd>
              </div>
              <div className="flex gap-2 sm:justify-end">
                <dt className="text-text-secondary">Status</dt>
                <dd className="text-text">
                  {bill.voided ? "Void" : paymentStatusLabels[bill.paymentStatus]}
                </dd>
              </div>
              {order ? (
                <div className="flex gap-2 sm:justify-end">
                  <dt className="text-text-secondary">Order</dt>
                  <dd className="font-mono text-text">{order.number}</dd>
                </div>
              ) : null}
            </dl>
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <Party
              title="From"
              lines={[
                seller.name,
                seller.tradingName && seller.tradingName !== seller.name
                  ? `Trading as ${seller.tradingName}`
                  : null,
                seller.address,
                seller.phone ? formatWhatsapp(seller.phone) : null,
                seller.vatNumber ? `VAT number ${seller.vatNumber}` : null,
              ]}
            />
            <Party
              title="To"
              lines={[
                bill.buyer.name,
                bill.buyer.shop,
                formatWhatsapp(`+${bill.buyer.phone.replace(/^\+/, "")}`),
                bill.buyer.address,
              ]}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-body">
              <thead>
                <tr className="border-b border-border text-left text-small font-medium text-text-secondary">
                  <th scope="col" className="py-2 pr-4 font-medium">
                    Item
                  </th>
                  <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">
                    Unit price
                  </th>
                  <th scope="col" className="hidden py-2 pr-4 text-right font-medium sm:table-cell">
                    Qty
                  </th>
                  <th scope="col" className="py-2 text-right font-medium">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {bill.lines.map((line) => (
                  <tr key={line.id} className="align-top">
                    <td className="py-3 pr-4">
                      <p className="text-text">{line.productName}</p>
                      <p className="text-small text-text-secondary">
                        {[line.variantLabel, `SKU ${line.sku}`].filter(Boolean).join(" · ")}
                      </p>
                      <p className="text-small text-text-secondary tabular-nums sm:hidden">
                        {line.quantity} × {formatBillMoney(line.unitPrice, bill.currency)}
                      </p>
                    </td>
                    <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">
                      {formatBillMoney(line.unitPrice, bill.currency)}
                    </td>
                    <td className="hidden py-3 pr-4 text-right tabular-nums sm:table-cell">
                      {line.quantity}
                    </td>
                    <td className="py-3 text-right tabular-nums">
                      {formatBillMoney(line.lineTotal, bill.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="flex flex-col gap-2 sm:ml-auto sm:w-80">
            <Amount label="Subtotal" cents={bill.subtotal} currency={bill.currency} />
            {bill.discount > 0 ? (
              <Amount label="Discount" cents={bill.discount} currency={bill.currency} minus />
            ) : null}
            {bill.deliveryFee > 0 ? (
              <Amount label="Delivery" cents={bill.deliveryFee} currency={bill.currency} />
            ) : null}
            {bill.vatRateBp > 0 ? (
              <Amount
                label={`VAT ${formatPercentOff(bill.vatRateBp)}`}
                cents={bill.vat}
                currency={bill.currency}
              />
            ) : null}
            <Amount label="Total" cents={bill.total} currency={bill.currency} strong />
            {bill.paidTotal > 0 ? (
              <>
                <Amount label="Paid" cents={bill.paidTotal} currency={bill.currency} />
                <Amount label="Balance" cents={balance} currency={bill.currency} />
              </>
            ) : null}
          </dl>

          {bill.footer ? (
            <p className="border-t border-border pt-4 text-body whitespace-pre-line text-text-secondary">
              {bill.footer}
            </p>
          ) : null}
        </CardBody>
      </Card>

      <Payments
        slug={business.slug}
        billId={bill.id}
        currency={bill.currency}
        balance={balance}
        today={isoDate(new Date(), business.timeZone)}
        dates={dates}
        payments={shown}
        open={!bill.voided}
      />
    </div>
  );
}

function BillSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <Skeleton className="h-5 w-32" />
      <div className="flex flex-col gap-4 sm:flex-row sm:justify-between">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-11 w-56" />
      </div>
      <Skeleton className="h-160 w-full max-w-4xl rounded-lg" />
    </div>
  );
}

export default function BillPage(props: PageProps<"/w/[business]/bills/[id]">) {
  return (
    <Suspense fallback={<BillSkeleton />}>
      <BillView params={props.params} />
    </Suspense>
  );
}
