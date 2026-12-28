import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatDate, isoDate } from "@/lib/time";
import { listMembers } from "@/modules/accounts/team";
import { listPayments } from "@/modules/billing/payments";
import { billDocument } from "@/modules/billing/bill-document";
import { getBill, type Bill } from "@/modules/billing/bills";
import { billLabelWords, balanceOf, paymentStatusLabels } from "@/modules/billing/rules";
import { getOrderSummary } from "@/modules/orders/order-detail";
import { orderActions } from "@/modules/orders/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { Page, PageHeader, PageSkeleton } from "@/ui/page";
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
    <Page>
      <div className="flex flex-col gap-4 print:hidden">
        <PageHeader
          back={
            order
              ? {
                  href: `/w/${business.slug}/orders?order=${order.id}`,
                  label: (
                    <span>
                      Order <span className="font-mono">{order.number}</span>
                    </span>
                  ),
                }
              : undefined
          }
          title={
            <>
              {name.title} <span className="font-mono">{bill.number}</span>
            </>
          }
          badge={
            bill.voided ? (
              <Badge tone="outline">Void</Badge>
            ) : (
              <Badge tone={statusTones[bill.paymentStatus]}>
                {paymentStatusLabels[bill.paymentStatus]}
              </Badge>
            )
          }
          actions={
            <BillActions
              slug={business.slug}
              billId={bill.id}
              orderId={bill.orderId}
              canShare={canShare}
            />
          }
        />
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
    </Page>
  );
}

function BillSkeleton() {
  return (
    <PageSkeleton label="Loading bill" action>
      <Skeleton className="h-160 w-full max-w-4xl rounded-lg" />
    </PageSkeleton>
  );
}

export default function BillPage(props: PageProps<"/w/[business]/bills/[id]">) {
  return (
    <Suspense fallback={<BillSkeleton />}>
      <BillView params={props.params} />
    </Suspense>
  );
}
