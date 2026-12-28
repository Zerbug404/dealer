import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { ArrowLeft } from "lucide-react";
import { formatDate, isoDate } from "@/lib/time";
import { listMembers } from "@/modules/accounts/team";
import { listPayments } from "@/modules/billing/payments";
import { billDocument } from "@/modules/billing/bill-document";
import { getBill, type Bill } from "@/modules/billing/bills";
import { billLabelWords, balanceOf, paymentStatusLabels } from "@/modules/billing/rules";
import { getOrderSummary } from "@/modules/orders/order-detail";
import { orderActions } from "@/modules/orders/rules";
import { Badge, type BadgeTone } from "@/ui/badge";

import { Skeleton } from "@/ui/skeleton";
import { loadSellerWorkspace } from "../../workspace";
import { BillSheet } from "../../../../bill-sheet";
import { BillActions } from "./bill-actions";
import { Payments, type ShownPayment } from "./payments";

export const metadata: Metadata = { title: "Bill · DEALER" };

const statusTones: Record<Bill["paymentStatus"], BadgeTone> = {
  unpaid: "warning",
  part_paid: "neutral",
  paid: "brand",
};

async function BillView({ params }: { params: PageProps<"/w/[business]/bills/[id]">["params"] }) {
  const { business: slug, id } = await params;
  const { user, business } = await loadSellerWorkspace(slug);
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

  return (
    <div className="flex flex-col gap-6">
      <div className="flex max-w-4xl flex-col gap-4 print:hidden">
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

      <BillSheet bill={billDocument(bill, business.timeZone)} />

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
