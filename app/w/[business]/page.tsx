import {
  Circle,
  CircleCheck,
  ClipboardList,
  ExternalLink,
  Eye,
  FileUp,
  Package,
  Plus,
  Tags,
  Wallet,
} from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { cn } from "@/lib/cn";
import { formatMoney } from "@/lib/money";
import {
  defaultRangeDays,
  parseRangeDays,
  percentChange,
  rangeDates,
  rangeDays,
  type PeriodValue,
  type RangeDays,
} from "@/lib/ranges";
import { formatDate, greeting } from "@/lib/time";
import { countEvents, eventsByDay } from "@/modules/analytics/queries";
import { countOpenBills } from "@/modules/billing/bills-list";
import { countPendingOrders } from "@/modules/orders/orders-list";
import {
  dailyOrderTotals,
  orderTotals,
  recentOrders,
  topSellingProducts,
} from "@/modules/orders/overview";
import { countOpenTradeRequests } from "@/modules/pricing/trade-requests";
import { Badge } from "@/ui/badge";
import { DailyChart } from "@/ui/chart";
import { StatCard } from "@/ui/stat-card";
import { OrderStatusBadge } from "../../order-status-badge";
import { businessTypeLabels } from "@/modules/accounts/business-types";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { getStorefrontSettings } from "@/modules/accounts/businesses";
import { listMembers } from "@/modules/accounts/team";
import { productTotals } from "@/modules/catalog/queries";
import { hasTradePriceList } from "@/modules/pricing/price-lists";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { storeDomain } from "@/lib/site";
import { getCheckoutSettings } from "@/modules/orders/checkout";
import { loadWorkspace } from "./workspace";

export const metadata: Metadata = { title: "Overview · DEALER" };

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-small text-text-secondary">{label}</dt>
      <dd className="text-body break-words text-text">{children}</dd>
    </div>
  );
}

type SetupStep = { label: string; done: boolean; href?: string; action?: string };

/** Only steps that work today. Hidden once all are done. */
function SetupChecklist({ steps }: { steps: SetupStep[] }) {
  const remaining = steps.filter((step) => !step.done).length;
  if (remaining === 0) return null;
  return (
    <Card id="setup" className="max-w-2xl scroll-mt-24">
      <CardHeader
        title="Set up your business"
        description={
          <span className="tabular-nums">
            {steps.length - remaining} of {steps.length} done
          </span>
        }
      />
      <CardBody>
        <ol className="flex flex-col divide-y divide-border">
          {steps.map((step) => (
            <li
              key={step.label}
              className="flex min-h-touch items-center gap-3 py-3 first:pt-0 last:pb-0"
            >
              {step.done ? (
                <CircleCheck
                  aria-hidden="true"
                  className="size-5 shrink-0 text-brand-600"
                  strokeWidth={1.5}
                />
              ) : (
                <Circle
                  aria-hidden="true"
                  className="size-5 shrink-0 text-text-secondary"
                  strokeWidth={1.5}
                />
              )}
              <span
                className={
                  step.done ? "flex-1 text-body text-text-secondary" : "flex-1 text-body text-text"
                }
              >
                {step.label}
                <span className="sr-only">{step.done ? ", done" : ", to do"}</span>
              </span>
              {!step.done && step.href ? (
                <Link href={step.href} className={buttonClasses({ variant: "secondary" })}>
                  {step.action}
                </Link>
              ) : null}
            </li>
          ))}
        </ol>
      </CardBody>
    </Card>
  );
}

const count = new Intl.NumberFormat("en-US");
const plural = (value: number, one: string, many: string) =>
  `${count.format(value)} ${value === 1 ? one : many}`;

const chartMetrics = ["sales", "orders", "visits"] as const;
type ChartMetric = (typeof chartMetrics)[number];
const chartLabels: Record<ChartMetric, string> = {
  sales: "Sales",
  orders: "Orders",
  visits: "Store visits",
};

function parseChart(raw: string | string[] | undefined): ChartMetric {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return chartMetrics.find((metric) => metric === value) ?? "sales";
}

function overviewHref(slug: string, days: RangeDays, chart: ChartMetric) {
  const params = new URLSearchParams();
  if (days !== defaultRangeDays) params.set("range", String(days));
  if (chart !== "sales") params.set("chart", chart);
  const query = params.toString();
  return query ? `/w/${slug}?${query}` : `/w/${slug}`;
}

function RangePicker({ slug, days, chart }: { slug: string; days: RangeDays; chart: ChartMetric }) {
  return (
    <nav aria-label="Date range">
      <ul className="inline-flex rounded-md border border-border bg-surface p-1">
        {rangeDays.map((option) => {
          const active = option === days;
          return (
            <li key={option}>
              <Link
                href={overviewHref(slug, option, chart)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex h-touch items-center rounded-sm px-3 text-body font-medium whitespace-nowrap",
                  active ? "bg-brand-50 text-brand-700" : "text-text-secondary hover:text-text",
                )}
              >
                {option} days
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function change(value: PeriodValue, days: RangeDays) {
  const percent = percentChange(value);
  return percent === null ? null : { percent, against: `vs previous ${days} days` };
}

type ActionItem = { label: string; href: string };

/** Things waiting on the business. Shown only when something is waiting. */
function NeedsAction({ items }: { items: ActionItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="needs-action" className="flex flex-col gap-3">
      <h2 id="needs-action" className="text-body font-medium text-text-secondary">
        Needs action
      </h2>
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li key={item.href}>
            <Link
              href={item.href}
              className="inline-flex h-touch items-center rounded-md border border-warning-bg bg-warning-bg px-4 text-body font-medium text-text hover:border-warning"
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

async function Overview({
  params,
  searchParams,
}: {
  params: PageProps<"/w/[business]">["params"];
  searchParams: PageProps<"/w/[business]">["searchParams"];
}) {
  const [{ business: slug }, raw] = await Promise.all([params, searchParams]);
  const { user, role, business } = await loadWorkspace(slug);
  const days = parseRangeDays(raw.range);
  const chart = parseChart(raw.chart);
  const range = { days, timeZone: business.timeZone };
  const owner = role === "owner";
  const [totals, visits, products, recent, top, pending, openBills, ownerData, daily] =
    await Promise.all([
      orderTotals(business.id, user.id, range),
      countEvents(business.id, user.id, "visit", range),
      productTotals(business.id, user.id),
      recentOrders(business.id, user.id),
      topSellingProducts(business.id, user.id, range),
      countPendingOrders(business.id, user.id),
      countOpenBills(business.id, user.id),
      owner
        ? Promise.all([
            listMembers(business.id, user.id),
            getStorefrontSettings(business.id, user.id),
            hasTradePriceList(business.id, user.id),
            getCheckoutSettings(business.id, user.id),
            countOpenTradeRequests(business.id, user.id),
          ])
        : null,
      chart === "visits"
        ? eventsByDay(business.id, user.id, "visit", range)
        : dailyOrderTotals(business.id, user.id, range).then(
            (byDay) => new Map([...byDay].map(([day, value]) => [day, value[chart]])),
          ),
    ]);
  const points = rangeDates(range).map((date) => ({ date, value: daily.get(date) ?? 0 }));
  // The first given name, skipping a title such as "Mr" or "Dr".
  const names = user.name.includes("@") ? [] : user.name.split(/\s+/);
  const firstName =
    names.find((name) => !/^(mr|mrs|ms|miss|dr|prof|rev)\.?$/i.test(name)) ?? names[0] ?? "";
  await io();
  const hello = greeting(new Date(), business.timeZone);
  const base = `/w/${business.slug}`;

  const steps: SetupStep[] = ownerData
    ? [
        { label: "Create your business", done: true },
        {
          label: "Add your logo",
          done: Boolean(business.logoPath),
          href: `${base}/settings`,
          action: "Add logo",
        },
        {
          label: "Add your products",
          done: products.products > 0,
          href: `${base}/products/import`,
          action: "Import products",
        },
        {
          label: "Style your store",
          done: ownerData[1].saved,
          href: `${base}/storefront`,
          action: "Style store",
        },
        {
          label: "Set up checkout",
          done: ownerData[3].saved,
          href: `${base}/checkout`,
          action: "Set up checkout",
        },
        {
          label: "Create a price list",
          done: ownerData[2],
          href: `${base}/price-lists`,
          action: "Add price list",
        },
        {
          label: "Invite your team",
          done: ownerData[0].length > 1,
          href: `${base}/team`,
          action: "Invite",
        },
      ]
    : [];
  const stepsLeft = steps.filter((step) => !step.done).length;
  const tradeRequests = ownerData?.[4] ?? 0;
  const actions: ActionItem[] = [
    ...(pending > 0
      ? [{ label: plural(pending, "pending order", "pending orders"), href: `${base}/orders` }]
      : []),
    ...(tradeRequests > 0
      ? [
          {
            label: plural(tradeRequests, "trade request", "trade requests"),
            href: `${base}/trade-requests`,
          },
        ]
      : []),
    ...(openBills > 0
      ? [{ label: plural(openBills, "unpaid bill", "unpaid bills"), href: `${base}/bills` }]
      : []),
    ...(stepsLeft > 0 && totals.anyOrders
      ? [{ label: plural(stepsLeft, "setup step left", "setup steps left"), href: "#setup" }]
      : []),
  ];

  const checklist = <SetupChecklist steps={steps} />;
  const quickActions = (
    <Card className={totals.anyOrders ? "self-start" : "max-w-2xl"}>
      <CardHeader title="Quick actions" />
      <CardBody>
        <ul className="flex flex-wrap gap-3">
          <li>
            <Link
              href={`${base}/products?new=1`}
              className={buttonClasses({ variant: "secondary" })}
            >
              <Plus aria-hidden strokeWidth={1.5} />
              Add product
            </Link>
          </li>
          <li>
            <Link
              href={`${base}/products/import`}
              className={buttonClasses({ variant: "secondary" })}
            >
              <FileUp aria-hidden strokeWidth={1.5} />
              Import products
            </Link>
          </li>
          {owner ? (
            <li>
              <Link
                href={`${base}/price-lists`}
                className={buttonClasses({ variant: "secondary" })}
              >
                <Tags aria-hidden strokeWidth={1.5} />
                Create price list
              </Link>
            </li>
          ) : null}
          <li>
            <a
              href={`/s/${business.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClasses({ variant: "secondary" })}
            >
              <ExternalLink aria-hidden strokeWidth={1.5} />
              View store
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </li>
        </ul>
      </CardBody>
    </Card>
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold text-text">
            {firstName ? `${hello}, ${firstName}` : hello}
          </h1>
          <p className="text-body text-text-secondary">
            {totals.anyOrders
              ? `${business.name} over the last ${days} days.`
              : `This is the workspace for ${business.name}.`}
          </p>
        </div>
        {totals.anyOrders ? <RangePicker slug={business.slug} days={days} chart={chart} /> : null}
      </div>

      <NeedsAction items={actions} />

      {totals.anyOrders ? (
        <>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
            <li>
              <StatCard
                className="h-full"
                icon={Wallet}
                label="Sales"
                value={formatMoney(totals.sales.current)}
                change={change(totals.sales, days)}
              />
            </li>
            <li>
              <StatCard
                className="h-full"
                icon={ClipboardList}
                label="Orders"
                value={count.format(totals.orders.current)}
                change={change(totals.orders, days)}
              />
            </li>
            <li>
              <StatCard
                className="h-full"
                icon={Package}
                label="Active products"
                value={count.format(products.active)}
              />
            </li>
            <li>
              <StatCard
                className="h-full"
                icon={Eye}
                label="Store visits"
                value={count.format(visits.current)}
                change={change(visits, days)}
              />
            </li>
          </ul>

          <div className="grid gap-6 xl:grid-cols-3">
            <Card className="min-w-0 xl:col-span-2">
              <CardHeader
                title={`${chartLabels[chart]} per day`}
                description={`Last ${days} days`}
              />
              <CardBody className="flex flex-col gap-4">
                <nav aria-label="Chart">
                  <ul className="flex flex-wrap gap-2">
                    {chartMetrics.map((metric) => {
                      const active = metric === chart;
                      return (
                        <li key={metric}>
                          <Link
                            href={overviewHref(business.slug, days, metric)}
                            scroll={false}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "inline-flex h-touch items-center rounded-md border px-3 text-body font-medium sm:h-10",
                              active
                                ? "border-brand-600 bg-brand-50 text-brand-700"
                                : "border-border bg-surface text-text hover:bg-bg",
                            )}
                          >
                            {chartLabels[metric]}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </nav>
                <DailyChart
                  label={chartLabels[chart]}
                  points={points}
                  unit={chart === "sales" ? "money" : "count"}
                />
              </CardBody>
            </Card>
            {quickActions}
          </div>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card>
              <CardHeader
                title="Recent orders"
                action={
                  <Link
                    href={`${base}/orders?status=all`}
                    className="inline-flex min-h-touch items-center text-body font-medium text-accent underline-offset-4 hover:underline sm:min-h-0"
                  >
                    View all
                  </Link>
                }
              />
              <CardBody className="pt-3 sm:pt-3">
                <ul className="flex flex-col divide-y divide-border">
                  {recent.map((row) => (
                    <li key={row.id}>
                      <Link
                        href={`${base}/orders?status=all&order=${row.id}`}
                        className="-mx-2 flex items-start justify-between gap-4 rounded-md px-2 py-3 hover:bg-bg"
                      >
                        <span className="flex min-w-0 flex-col gap-1">
                          <span className="truncate text-body text-text">
                            {row.shopName ?? row.customerName}
                          </span>
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-text-secondary">
                            <span className="font-mono">{row.number}</span>
                            <span aria-hidden="true">·</span>
                            <span className="whitespace-nowrap">
                              {formatDate(row.submittedAt, business.timeZone)}
                            </span>
                            <Badge tone="neutral">{row.priceListName}</Badge>
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1">
                          <span className="text-body font-medium text-text tabular-nums">
                            {formatMoney(row.total)}
                          </span>
                          <OrderStatusBadge status={row.status} />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>

            <Card>
              <CardHeader
                title="Top selling products"
                description={`By confirmed sales, last ${days} days`}
              />
              <CardBody className="pt-3 sm:pt-3">
                {top.length === 0 ? (
                  <p className="py-3 text-body text-text-secondary">
                    No confirmed sales in the last {days} days.
                  </p>
                ) : (
                  <ol className="flex flex-col divide-y divide-border">
                    {top.map((row, index) => (
                      <li
                        key={`${index}-${row.name}`}
                        className="flex min-h-touch items-center gap-3 py-3"
                      >
                        <span className="w-5 shrink-0 text-body text-text-secondary tabular-nums">
                          {index + 1}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="truncate text-body text-text">{row.name}</span>
                          <span className="text-small text-text-secondary tabular-nums">
                            {plural(row.quantity, "unit", "units")}
                          </span>
                        </span>
                        <span className="text-body font-medium text-text tabular-nums">
                          {formatMoney(row.value)}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </CardBody>
            </Card>
          </div>
        </>
      ) : (
        checklist
      )}

      {totals.anyOrders ? null : quickActions}

      {totals.anyOrders ? checklist : null}

      <Card className="max-w-2xl">
        <CardHeader title="Your store" />
        <CardBody>
          <dl className="grid gap-5 sm:grid-cols-2">
            <Detail label="Store link">
              <span className="break-all">
                {storeDomain}/{business.slug}
              </span>
            </Detail>
            <Detail label="WhatsApp number">
              {business.whatsapp ? (
                <span className="tabular-nums">{formatWhatsapp(business.whatsapp)}</span>
              ) : (
                <Link
                  href={`${base}/settings`}
                  className="text-accent underline-offset-4 hover:underline"
                >
                  Not set. Add it in Settings
                </Link>
              )}
            </Detail>
            <Detail label="Business type">{businessTypeLabels[business.businessType]}</Detail>
            <Detail label="City">{business.city}</Detail>
          </dl>
        </CardBody>
      </Card>
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading overview"
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-72 max-w-full" />
        <Skeleton className="h-5 w-56" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4 xl:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <Skeleton key={key} className="h-24 rounded-lg" />
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-3">
        <Skeleton className="h-96 rounded-lg xl:col-span-2" />
        <Skeleton className="h-48 rounded-lg" />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <Skeleton className="h-80 rounded-lg" />
        <Skeleton className="h-80 rounded-lg" />
      </div>
    </div>
  );
}

export default function OverviewPage(props: PageProps<"/w/[business]">) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
