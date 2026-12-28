import { ChartColumn, ExternalLink } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { formatMoney } from "@/lib/money";
import { defaultRangeDays, parseRangeDays, rangeDates, type RangeDays } from "@/lib/ranges";
import { storePath } from "@/lib/store-path";
import {
  eventsByDay,
  funnelCounts,
  topProductEvents,
  type ProductEventRow,
} from "@/modules/analytics/queries";
import { funnelSteps, stepRate } from "@/modules/analytics/rules";
import { topSellingProducts } from "@/modules/orders/overview";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { DailyChart } from "@/ui/chart";
import { EmptyState } from "@/ui/empty-state";
import { Skeleton } from "@/ui/skeleton";
import { RangePicker } from "../range-picker";
import { loadSellerWorkspace } from "../workspace";

// Analytics (docs/specs/M5-billing.md, ticket 9): the storefront funnel, top products
// and visits per day for the range, in the business's time zone. Events hold no
// personal data; sales come from orders.

export const metadata: Metadata = { title: "Analytics · DEALER" };

const count = new Intl.NumberFormat("en-US");

function analyticsHref(slug: string, days: RangeDays) {
  return days === defaultRangeDays ? `/w/${slug}/analytics` : `/w/${slug}/analytics?range=${days}`;
}

function Ranked({
  title,
  rows,
  empty,
}: {
  title: string;
  rows: { key: string; name: string; value: string }[];
  empty: string;
}) {
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody className="pt-3 sm:pt-3">
        {rows.length === 0 ? (
          <p className="py-3 text-body text-text-secondary">{empty}</p>
        ) : (
          <ol className="flex flex-col divide-y divide-border">
            {rows.map((row, index) => (
              <li key={row.key} className="flex min-h-touch items-center gap-3 py-3">
                <span className="w-5 shrink-0 text-body text-text-secondary tabular-nums">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-body text-text">{row.name}</span>
                <span className="text-body font-medium text-text tabular-nums">{row.value}</span>
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );
}

const byEvents = (rows: ProductEventRow[], unit: string, units: string) =>
  rows.map((row) => ({
    key: row.productId,
    name: row.name,
    value: `${count.format(row.count)} ${row.count === 1 ? unit : units}`,
  }));

async function Analytics({
  params,
  searchParams,
}: {
  params: PageProps<"/w/[business]/analytics">["params"];
  searchParams: PageProps<"/w/[business]/analytics">["searchParams"];
}) {
  const [{ business: slug }, raw] = await Promise.all([params, searchParams]);
  const { user, business } = await loadSellerWorkspace(slug);
  const days = parseRangeDays(raw.range);
  const range = { days, timeZone: business.timeZone };
  const [funnel, visits, views, adds, sold] = await Promise.all([
    funnelCounts(business.id, user.id, range),
    eventsByDay(business.id, user.id, "visit", range),
    topProductEvents(business.id, user.id, "product_view", range),
    topProductEvents(business.id, user.id, "add_to_cart", range),
    topSellingProducts(business.id, user.id, range),
  ]);
  const anything = Object.values(funnel).some((value) => value > 0) || sold.length > 0;
  const widest = Math.max(1, ...funnelSteps.map((step) => funnel[step.kind]));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-title font-semibold text-text">Analytics</h1>
          <p className="text-body text-text-secondary">
            How shoppers moved through your store in the last {days} days.
          </p>
        </div>
        <RangePicker days={days} hrefFor={(option) => analyticsHref(business.slug, option)} />
      </div>

      {anything ? (
        <>
          <Card>
            <CardHeader
              title="Store funnel"
              description="Each step as a share of the step before."
            />
            <CardBody>
              <ol className="flex flex-col gap-4">
                {funnelSteps.map((step, index) => {
                  const value = funnel[step.kind];
                  const previous = index === 0 ? null : funnel[funnelSteps[index - 1]!.kind];
                  // A later step can outnumber the one before (many views per visit): no rate then.
                  const rate =
                    previous === null || value > previous ? null : stepRate(value, previous);
                  return (
                    <li key={step.kind} className="flex flex-col gap-2">
                      <div className="flex items-baseline justify-between gap-4">
                        <span className="text-body text-text">{step.label}</span>
                        <span className="flex items-baseline gap-3">
                          {rate !== null ? (
                            <span className="text-small text-text-secondary tabular-nums">
                              {rate}%<span className="sr-only"> of the step before</span>
                            </span>
                          ) : null}
                          <span className="min-w-10 text-right text-body font-medium text-text tabular-nums">
                            {count.format(value)}
                          </span>
                        </span>
                      </div>
                      <div aria-hidden="true" className="h-2 rounded-sm bg-muted">
                        <div
                          className="h-2 rounded-sm bg-brand-600"
                          style={{
                            width: `${Math.max(value > 0 ? 1 : 0, (value * 100) / widest)}%`,
                          }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            </CardBody>
          </Card>

          <Card className="min-w-0">
            <CardHeader title="Store visits per day" description={`Last ${days} days`} />
            <CardBody>
              <DailyChart
                label="Store visits"
                unit="count"
                points={rangeDates(range).map((date) => ({ date, value: visits.get(date) ?? 0 }))}
              />
            </CardBody>
          </Card>

          <div className="grid gap-6 xl:grid-cols-3">
            <Ranked
              title="Most viewed"
              rows={byEvents(views, "view", "views")}
              empty={`No product views in the last ${days} days.`}
            />
            <Ranked
              title="Most added to cart"
              rows={byEvents(adds, "add", "adds")}
              empty={`Nothing added to cart in the last ${days} days.`}
            />
            <Ranked
              title="Top by confirmed sales"
              rows={sold.map((row, index) => ({
                key: `${index}-${row.name}`,
                name: row.name,
                value: formatMoney(row.value),
              }))}
              empty={`No confirmed sales in the last ${days} days.`}
            />
          </div>
        </>
      ) : (
        <Card>
          <EmptyState
            icon={ChartColumn}
            title="No store activity yet"
            description={`Numbers appear here after your store's first visitors. Nothing was recorded in the last ${days} days.`}
            action={
              <a
                href={storePath(business.slug)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses({ variant: "secondary" })}
              >
                <ExternalLink aria-hidden strokeWidth={1.5} />
                {business.storeState === "open" ? "View store" : "Preview store"}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            }
          />
        </Card>
      )}
    </div>
  );
}

function AnalyticsSkeleton() {
  return (
    <div
      className="flex flex-col gap-6"
      role="status"
      aria-busy="true"
      aria-label="Loading analytics"
    >
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-5 w-96 max-w-full" />
      </div>
      <Skeleton className="h-96 w-full rounded-lg" />
      <Skeleton className="h-80 w-full rounded-lg" />
    </div>
  );
}

export default function AnalyticsPage(props: PageProps<"/w/[business]/analytics">) {
  return (
    <Suspense fallback={<AnalyticsSkeleton />}>
      <Analytics params={props.params} searchParams={props.searchParams} />
    </Suspense>
  );
}
