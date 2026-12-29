import { ArrowUpRight } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";
import { signInPath } from "@/lib/auth-paths";
import { demoKind, whatsappUrl } from "@/lib/demo";
import { isLinkPreview } from "@/lib/link-preview";
import { formatMoney } from "@/lib/money";
import { siteOrigin } from "@/lib/site-origin";
import { formatDateTime } from "@/lib/time";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { switchAccount } from "@/modules/accounts/auth-actions";
import { openOrderBill } from "@/modules/billing/bill-link";
import { billLabelWords, paymentStatusLabels } from "@/modules/billing/rules";
import { savedQuantity } from "@/modules/catalog/units";
import { openOrder, type OrderLinkView, type WayIn } from "@/modules/orders/order-link";
import { currentOrderVisitor } from "@/modules/orders/order-visitor";
import { buyerMessage } from "@/modules/orders/rules";
import { productCountLabel } from "@/modules/storefront/rules";
import { Badge } from "@/ui/badge";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { OrderStatusBadge } from "../../order-status-badge";
import { StatusPage } from "@/ui/status-page";
import { WhatsAppMark } from "@/ui/whatsapp-mark";
import { NumberCheck } from "./number-check";
import { OrderBarSpace, OrderFrame } from "./order-frame";
import { orderLinkMetadata } from "./order-link-metadata";

// The buyer's order page (docs/specs/M4-orders.md, ticket 6). The buyer and the seller's team
// see the full order; anyone else with the link gets a short view and the way to open the rest
// (decision 0030). The database leaves out what the visitor may not see. The page is never
// indexed or shared from a cache, because it reads the database on every request.

export const metadata = orderLinkMetadata("Your order · DEALER");

function statusText(order: OrderLinkView): string {
  if (order.viewer === "seller" && order.status === "pending") {
    return "This order is waiting for you to confirm it.";
  }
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

const homeLink = (
  <Link href="/" className={buttonClasses({ variant: "secondary", size: "lg" })}>
    Go to DEALER
  </Link>
);

/** Signing in from an order link, or changing the account when this one cannot open it. */
function SignIn({
  token,
  email,
  primary,
}: {
  token: string;
  email: string | null;
  primary: boolean;
}) {
  const next = `/o/${token}`;
  if (!email) {
    return (
      <Link
        href={signInPath(next)}
        className={buttonClasses({
          variant: primary ? "primary" : "secondary",
          size: "lg",
          className: "w-full sm:w-auto sm:self-start",
        })}
      >
        Sign in
      </Link>
    );
  }
  return (
    <form action={switchAccount} className="flex flex-col gap-3">
      <input type="hidden" name="next" value={next} />
      <p className="text-body break-words text-text-secondary">
        You are signed in as {email}. This account can’t open the full order.
      </p>
      <Button
        type="submit"
        size="lg"
        variant={primary ? "primary" : "secondary"}
        className="w-full sm:w-auto sm:self-start"
      >
        Switch account
      </Button>
    </form>
  );
}

/** The way to the full order: the order's WhatsApp number, or signing in. */
function OpenFully({ token, email, wayIn }: { token: string; email: string | null; wayIn: WayIn }) {
  if (wayIn === "sign_in") return <SignIn token={token} email={email} primary />;
  if (wayIn !== "number") return null;
  return (
    <div className="flex w-full flex-col gap-5">
      <NumberCheck token={token} />
      <div className="flex flex-col gap-3 border-t border-border pt-4">
        {email ? null : (
          <p className="text-body text-text-secondary">Ordered while signed in, or work here?</p>
        )}
        <SignIn token={token} email={email} primary={false} />
      </div>
    </div>
  );
}

async function Order({ params }: { params: PageProps<"/o/[token]">["params"] }) {
  const [{ token }, requestHeaders] = await Promise.all([params, headers()]);
  // Chat apps that fetch the link to draw its preview never get the order itself.
  if (isLinkPreview(requestHeaders.get("user-agent"))) {
    return (
      <StatusPage title="Order details" description="Open the link to view this order.">
        {homeLink}
      </StatusPage>
    );
  }
  const visitor = await currentOrderVisitor();
  const order = await openOrder(token, visitor);
  if (!order) {
    return (
      <StatusPage title="This order link is not valid" description="Ask the store for a new one.">
        {homeLink}
      </StatusPage>
    );
  }
  if (!order.shown) {
    return (
      <StatusPage
        title="This order isn’t shown right now"
        description={
          order.wayIn === "number"
            ? "If it’s yours, enter the WhatsApp number used for it."
            : order.wayIn === "sign_in"
              ? "If it’s yours, sign in to open it."
              : "Contact the store about it."
        }
      >
        {order.wayIn ? (
          <OpenFully token={token} email={visitor.email} wayIn={order.wayIn} />
        ) : (
          homeLink
        )}
      </StatusPage>
    );
  }
  const { customer, amounts } = order;
  const seller = order.viewer === "seller";
  const [origin, bill] = await Promise.all([
    siteOrigin(),
    order.viewer ? openOrderBill(token, visitor) : null,
  ]);
  const link = `${origin}/o/${token}`;
  const whatsapp =
    order.storeWhatsapp && !seller
      ? whatsappUrl(
          order.storeWhatsapp,
          buyerMessage({ store: order.storeName, number: order.number, link }),
        )
      : null;
  const items = order.lines.length;
  return (
    <OrderFrame store={{ slug: order.storeSlug, name: order.storeName }}>
      <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 py-6 sm:py-8 lg:px-6">
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1
              id="order-heading"
              tabIndex={-1}
              className="text-value font-semibold text-text sm:text-title"
            >
              Order <span className="font-mono">{order.number}</span>
            </h1>
            <OrderStatusBadge status={order.status} />
            {demoKind(order.storeSlug) ? <Badge tone="info">Demo order</Badge> : null}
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
                {seller ? (
                  <Link
                    href={`/w/${order.storeSlug}/orders?order=${order.orderId}`}
                    className={buttonClasses({ size: "lg", className: "sm:self-start" })}
                  >
                    Open in your workspace
                    <ArrowUpRight aria-hidden className="size-4" strokeWidth={1.5} />
                  </Link>
                ) : null}
                {whatsapp ? (
                  <a
                    href={whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={buttonClasses({
                      // One primary action: in the short view it is opening the order.
                      variant: order.wayIn ? "secondary" : "primary",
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

            {order.wayIn ? (
              <Card>
                <CardBody className="flex flex-col gap-4">
                  <div className="flex flex-col gap-1">
                    <h2 className="text-title-sm font-semibold text-text">See full details</h2>
                    <p className="text-body text-text-secondary">
                      {order.wayIn === "number"
                        ? "Enter the WhatsApp number used for this order. No account needed."
                        : amounts
                          ? "Sign in to see delivery details and the bill."
                          : "Sign in to see prices, delivery details and the bill."}
                    </p>
                  </div>
                  <OpenFully token={token} email={visitor.email} wayIn={order.wayIn} />
                </CardBody>
              </Card>
            ) : null}

            <Card>
              <CardBody className="flex flex-col gap-4">
                <h2 className="text-title-sm font-semibold text-text">
                  {productCountLabel(items)}
                </h2>
                <ul className="flex flex-col divide-y divide-border">
                  {order.lines.map((line, index) => (
                    <li
                      key={index}
                      className="flex items-start justify-between gap-4 py-3 first:pt-0 last:pb-0"
                    >
                      <div className="flex min-w-0 flex-col">
                        <span className="text-body-lg text-text sm:text-body">
                          {line.productName}
                        </span>
                        {line.variantLabel ? (
                          <span className="text-small text-text-secondary">
                            {line.variantLabel}
                          </span>
                        ) : null}
                        <span className="text-small text-text-secondary tabular-nums">
                          {line.unitPrice === null
                            ? `Quantity ${savedQuantity(line.quantity, line.unit)}`
                            : `${savedQuantity(line.quantity, line.unit)} × ${formatMoney(line.unitPrice)}`}
                        </span>
                      </div>
                      {line.lineTotal === null ? null : (
                        <span className="shrink-0 text-body font-medium text-text tabular-nums">
                          {formatMoney(line.lineTotal)}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>

            <Card>
              <CardBody className="flex flex-col gap-4">
                <h2 className="text-title-sm font-semibold text-text">
                  {order.viewer === "buyer" ? "Your details" : "Buyer"}
                </h2>
                <dl className="flex flex-col gap-3 text-body">
                  {customer ? (
                    <>
                      <Row term="Name">{customer.name}</Row>
                      {customer.phone ? (
                        <Row term="WhatsApp">{formatWhatsapp(`+${customer.phone}`)}</Row>
                      ) : null}
                      {customer.shopName ? <Row term="Shop">{customer.shopName}</Row> : null}
                      {customer.method === "delivery" ? (
                        <Row term="Deliver to">{customer.address ?? "Address deleted"}</Row>
                      ) : (
                        <Row term="Pickup">From {order.storeName}</Row>
                      )}
                      {customer.note ? <Row term="Note">{customer.note}</Row> : null}
                    </>
                  ) : (
                    <Row term="Name">
                      {order.customerInitial ? (
                        <>
                          <span aria-hidden>{order.customerInitial}••••</span>
                          <span className="sr-only">Starts with {order.customerInitial}</span>
                        </>
                      ) : (
                        "Deleted customer"
                      )}
                    </Row>
                  )}
                </dl>
              </CardBody>
            </Card>
          </div>

          {amounts ? (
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
                    <Badge>{amounts.priceListLabel}</Badge>
                  </dd>
                </div>
                <Amount label="Subtotal" value={formatMoney(amounts.subtotal)} />
                {amounts.delivery ? (
                  <Amount
                    label="Delivery"
                    value={amounts.deliveryFee === 0 ? "Free" : formatMoney(amounts.deliveryFee)}
                  />
                ) : null}
                {amounts.discount > 0 ? (
                  <Amount label="Discount" value={`−${formatMoney(amounts.discount)}`} />
                ) : null}
                <Amount label="Total" value={formatMoney(amounts.total)} strong />
              </dl>
              {bill ? (
                <div className="flex flex-col gap-3 border-t border-border pt-4">
                  <p className="text-body text-text">
                    {billLabelWords[bill.label].title}{" "}
                    <span className="font-mono">{bill.number}</span>
                    <span className="text-text-secondary">
                      {" · "}
                      {bill.voided ? "Void" : paymentStatusLabels[bill.paymentStatus]}
                    </span>
                  </p>
                  <Link
                    href={`/o/${token}/bill`}
                    className={buttonClasses({
                      variant: "secondary",
                      size: "lg",
                      className: "w-full",
                    })}
                  >
                    View {billLabelWords[bill.label].word}
                  </Link>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      </main>
    </OrderFrame>
  );
}

function OrderSkeleton() {
  return (
    <>
      <OrderBarSpace />
      <main
        aria-busy
        className="mx-auto flex w-full max-w-content flex-1 flex-col gap-6 px-4 py-6 sm:py-8 lg:px-6"
      >
        <div role="status" aria-label="Loading the order" className="flex flex-col gap-3">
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
    </>
  );
}

export default function OrderPage({ params }: PageProps<"/o/[token]">) {
  return (
    <Suspense fallback={<OrderSkeleton />}>
      <Order params={params} />
    </Suspense>
  );
}
