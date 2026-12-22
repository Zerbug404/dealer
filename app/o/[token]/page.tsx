import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { formatMoney } from "@/lib/money";
import { siteOrigin } from "@/lib/site-origin";
import { storePath } from "@/lib/store-path";
import { formatDateTime } from "@/lib/time";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { getBillByToken } from "@/modules/billing/bill-link";
import { billLabelWords, paymentStatusLabels } from "@/modules/billing/rules";
import { getOrderByToken, type OrderLinkView } from "@/modules/orders/order-link";
import { buyerMessage } from "@/modules/orders/rules";
import { Badge } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { OrderStatusBadge } from "../../order-status-badge";
import { StatusPage } from "@/ui/status-page";
import { WhatsAppMark } from "@/ui/whatsapp-mark";

// The buyer's order page (docs/specs/M4-orders.md, ticket 6). Anyone with the link
// sees this one order's buyer-safe fields; the page is never indexed or shared from
// a cache, because it reads the database on every request.

export const metadata: Metadata = {
  title: "Your order · DEALER",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

function statusText(order: OrderLinkView): string {
  const on = order.decidedAt ? ` on ${formatDateTime(order.decidedAt, order.timeZone)}` : "";
  switch (order.status) {
    case "pending":
      return `${order.storeName} has your order and will confirm it on WhatsApp.`;
    case "confirmed":
      return `${order.storeName} confirmed this order${on}.`;
    case "completed":
      return `This order was completed${on}.`;
    case "declined":
      return `${order.storeName} declined this order${on}.`;
    case "cancelled":
      return `${order.storeName} cancelled this order${on}.`;
  }
}

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:gap-4">
      <dt className="shrink-0 text-text-secondary sm:w-32">{term}</dt>
      <dd className="break-words whitespace-pre-line text-text">{children}</dd>
    </div>
  );
}

function Amount({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={
        strong
          ? "flex justify-between gap-4 border-t border-border pt-3 text-body-lg font-semibold text-text"
          : "flex justify-between gap-4 text-text-secondary"
      }
    >
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  );
}

async function Order({ params }: { params: PageProps<"/o/[token]">["params"] }) {
  const { token } = await params;
  const order = await getOrderByToken(token);
  if (!order) {
    return (
      <StatusPage
        title="This order link is not valid"
        description="Check the link in your WhatsApp chat with the store."
      >
        <Link href="/" className={buttonClasses({ variant: "secondary", size: "lg" })}>
          Go to DEALER
        </Link>
      </StatusPage>
    );
  }
  const [origin, bill] = await Promise.all([siteOrigin(), getBillByToken(token, order.number)]);
  const link = `${origin}/o/${token}`;
  const whatsapp = order.storeWhatsapp
    ? `https://wa.me/${order.storeWhatsapp}?text=${encodeURIComponent(
        buyerMessage({ store: order.storeName, number: order.number, link }),
      )}`
    : null;
  const items = order.lines.length;
  return (
    <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 py-6 sm:py-8 lg:px-6">
      <div className="flex flex-col gap-3">
        <Link
          href={storePath(order.storeSlug)}
          className="inline-flex min-h-touch items-center self-start text-body font-medium text-accent underline-offset-4 hover:underline"
        >
          {order.storeName}
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-value font-semibold text-text sm:text-title">
            Order <span className="font-mono">{order.number}</span>
          </h1>
          <OrderStatusBadge status={order.status} />
        </div>
        <p className="text-body text-text-secondary">
          Placed {formatDateTime(order.submittedAt, order.timeZone)}
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <Card>
            <CardBody className="flex flex-col gap-3">
              <p className="text-body-lg text-text">{statusText(order)}</p>
              {order.reason ? (
                <p className="rounded-md bg-muted px-4 py-3 text-body text-text">
                  <span className="font-medium">Reason: </span>
                  {order.reason}
                </p>
              ) : null}
              {whatsapp ? (
                <a
                  href={whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonClasses({
                    size: "lg",
                    className: "w-full max-w-full sm:w-auto sm:self-start",
                  })}
                >
                  <WhatsAppMark />
                  <span className="sm:hidden">Message on WhatsApp</span>
                  <span className="hidden truncate sm:inline">
                    Message {order.storeName} on WhatsApp
                  </span>
                </a>
              ) : null}
            </CardBody>
          </Card>

          <Card>
            <CardBody className="flex flex-col gap-4">
              <h2 className="text-title-sm font-semibold text-text">
                {items === 1 ? "1 item" : `${items} items`}
              </h2>
              <ul className="flex flex-col divide-y divide-border">
                {order.lines.map((line, index) => (
                  <li
                    key={`${line.sku}-${index}`}
                    className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex min-w-0 flex-col">
                      <span className="text-body-lg text-text sm:text-body">
                        {line.productName}
                      </span>
                      {line.variantLabel ? (
                        <span className="text-small text-text-secondary">{line.variantLabel}</span>
                      ) : null}
                      <span className="text-small text-text-secondary tabular-nums">
                        {line.quantity} × {formatMoney(line.unitPrice)}
                      </span>
                    </div>
                    <span className="shrink-0 text-body font-medium text-text tabular-nums">
                      {formatMoney(line.lineTotal)}
                    </span>
                  </li>
                ))}
              </ul>
            </CardBody>
          </Card>

          <Card>
            <CardBody className="flex flex-col gap-4">
              <h2 className="text-title-sm font-semibold text-text">Your details</h2>
              <dl className="flex flex-col gap-3 text-body">
                <Row term="Name">{order.customerName}</Row>
                {order.customerPhone ? (
                  <Row term="WhatsApp">{formatWhatsapp(`+${order.customerPhone}`)}</Row>
                ) : null}
                {order.shopName ? <Row term="Shop">{order.shopName}</Row> : null}
                {order.method === "delivery" ? (
                  <Row term="Deliver to">{order.address ?? "Address deleted"}</Row>
                ) : (
                  <Row term="Pickup">From {order.storeName}</Row>
                )}
                {order.note ? <Row term="Note">{order.note}</Row> : null}
              </dl>
            </CardBody>
          </Card>
        </div>

        <section
          aria-labelledby="order-summary"
          className="flex flex-col gap-4 rounded-lg border border-border bg-brand-50 p-5 sm:p-6 lg:sticky lg:top-6"
        >
          <h2 id="order-summary" className="text-title-sm font-semibold text-text">
            Order summary
          </h2>
          <dl className="flex flex-col gap-2 text-body">
            <div className="flex items-center justify-between gap-4 text-text-secondary">
              <dt>Prices</dt>
              <dd>
                <Badge>{order.priceListLabel}</Badge>
              </dd>
            </div>
            <Amount label="Subtotal" value={formatMoney(order.subtotal)} />
            {order.method === "delivery" ? (
              <Amount
                label="Delivery"
                value={order.deliveryFee === 0 ? "Free" : formatMoney(order.deliveryFee)}
              />
            ) : null}
            {order.discount > 0 ? (
              <Amount label="Discount" value={`−${formatMoney(order.discount)}`} />
            ) : null}
            <Amount label="Total" value={formatMoney(order.total)} strong />
          </dl>
          {bill ? (
            <div className="flex flex-col gap-3 border-t border-border pt-4">
              <p className="text-body text-text">
                {billLabelWords[bill.label].title} <span className="font-mono">{bill.number}</span>
                <span className="text-text-secondary">
                  {" · "}
                  {bill.voided ? "Void" : paymentStatusLabels[bill.paymentStatus]}
                </span>
              </p>
              <Link
                href={`/o/${token}/bill`}
                className={buttonClasses({ variant: "secondary", size: "lg", className: "w-full" })}
              >
                View {billLabelWords[bill.label].word}
              </Link>
            </div>
          ) : null}
        </section>
      </div>
    </main>
  );
}

function OrderSkeleton() {
  return (
    <main
      aria-busy
      className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 py-6 sm:py-8 lg:px-6"
    >
      <div role="status" aria-label="Loading the order" className="flex flex-col gap-3">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-5 w-44" />
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          <Skeleton className="h-36 w-full rounded-lg" />
          <Skeleton className="h-56 w-full rounded-lg" />
        </div>
        <Skeleton className="h-48 w-full rounded-lg" />
      </div>
    </main>
  );
}

export default function OrderPage({ params }: PageProps<"/o/[token]">) {
  return (
    <Suspense fallback={<OrderSkeleton />}>
      <Order params={params} />
    </Suspense>
  );
}
