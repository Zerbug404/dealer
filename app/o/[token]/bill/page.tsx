import { ArrowLeft, Download } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { openOrderBill } from "@/modules/billing/bill-link";
import { billLabelWords, paymentStatusLabels } from "@/modules/billing/rules";
import { openOrder } from "@/modules/orders/order-link";
import { currentOrderVisitor } from "@/modules/orders/order-visitor";
import { Badge, type BadgeTone } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Skeleton } from "@/ui/skeleton";
import { StatusPage } from "@/ui/status-page";
import { BillSheet } from "../../../bill-sheet";
import { OrderBarSpace, OrderFrame } from "../order-frame";
import { orderLinkMetadata } from "../order-link-metadata";

// The buyer's bill (docs/specs/M5-billing.md, ticket 7): the same bill the seller
// issued, read-only, for whoever may open the order in full (decision 0030). Buyer-safe fields
// only. Anyone else goes to the order page, whether or not there is a bill.

export const metadata = orderLinkMetadata("Your bill · DEALER");

const tones: Record<"unpaid" | "part_paid" | "paid", BadgeTone> = {
  unpaid: "warning",
  part_paid: "neutral",
  paid: "brand",
};

async function BuyerBill({ params }: { params: PageProps<"/o/[token]/bill">["params"] }) {
  const { token } = await params;
  const visitor = await currentOrderVisitor();
  const order = await openOrder(token, visitor);
  if (!order?.shown || !order.viewer) redirect(`/o/${encodeURIComponent(token)}`);
  const bill = await openOrderBill(token, visitor);
  const store = { slug: order.storeSlug, name: order.storeName };
  if (!bill) {
    return (
      <OrderFrame store={store}>
        <StatusPage
          title="There is no bill for this order yet"
          description={`${order.storeName} has not issued a bill for this order yet.`}
        >
          <Link
            href={`/o/${token}`}
            className={buttonClasses({ variant: "secondary", size: "lg" })}
          >
            Back to the order
          </Link>
        </StatusPage>
      </OrderFrame>
    );
  }
  const name = billLabelWords[bill.label];
  return (
    <OrderFrame store={store}>
      <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 py-6 sm:py-8 lg:px-6 print:max-w-none print:p-0">
        <div className="flex max-w-4xl flex-col gap-3 print:hidden">
          <Link
            href={`/o/${token}`}
            className="inline-flex min-h-touch items-center gap-2 self-start text-body font-medium text-accent underline-offset-4 hover:underline"
          >
            <ArrowLeft aria-hidden className="size-4" strokeWidth={1.5} />
            Order <span className="font-mono">{order.number}</span>
          </Link>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-value font-semibold text-text sm:text-title">
                {name.title} <span className="font-mono">{bill.number}</span>
              </h1>
              {bill.voided ? (
                <Badge tone="outline">Void</Badge>
              ) : (
                <Badge tone={tones[bill.paymentStatus]}>
                  {paymentStatusLabels[bill.paymentStatus]}
                </Badge>
              )}
            </div>
            <a
              href={`/o/${token}/bill/pdf`}
              download
              className={buttonClasses({ size: "lg", className: "w-full sm:w-auto" })}
            >
              <Download aria-hidden className="size-4" strokeWidth={1.5} />
              Download PDF
            </a>
          </div>
          {bill.voided ? (
            <p className="max-w-4xl rounded-md bg-muted px-4 py-3 text-body text-text">
              This {name.word} is void because {order.storeName} cancelled the order.
            </p>
          ) : null}
        </div>
        <BillSheet bill={bill} />
      </main>
    </OrderFrame>
  );
}

function BuyerBillSkeleton() {
  return (
    <>
      <OrderBarSpace />
      <main
        aria-busy
        className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 py-6 sm:py-8 lg:px-6"
      >
        <div role="status" aria-label="Loading the bill" className="flex flex-col gap-3">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-8 w-56" />
        </div>
        <Skeleton className="h-160 w-full max-w-4xl rounded-lg" />
      </main>
    </>
  );
}

export default function BuyerBillPage({ params }: PageProps<"/o/[token]/bill">) {
  return (
    <Suspense fallback={<BuyerBillSkeleton />}>
      <BuyerBill params={params} />
    </Suspense>
  );
}
