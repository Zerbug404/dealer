import { CircleCheck, Circle } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { io } from "next/cache";
import { Suspense } from "react";
import { greeting } from "@/lib/time";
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
    <Card className="max-w-2xl">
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

async function Overview({ params }: { params: PageProps<"/w/[business]">["params"] }) {
  const { business: slug } = await params;
  const { user, role, business } = await loadWorkspace(slug);
  const [members, totals, storefront, tradeList, checkout] =
    role === "owner"
      ? await Promise.all([
          listMembers(business.id, user.id),
          productTotals(business.id, user.id),
          getStorefrontSettings(business.id, user.id),
          hasTradePriceList(business.id, user.id),
          getCheckoutSettings(business.id, user.id),
        ])
      : [[], null, null, false, null];
  // The first given name, skipping a title such as "Mr" or "Dr".
  const names = user.name.includes("@") ? [] : user.name.split(/\s+/);
  const firstName =
    names.find((name) => !/^(mr|mrs|ms|miss|dr|prof|rev)\.?$/i.test(name)) ?? names[0] ?? "";
  await io();
  const hello = greeting(new Date(), business.timeZone);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title font-semibold text-text">
          {firstName ? `${hello}, ${firstName}` : hello}
        </h1>
        <p className="text-body text-text-secondary">This is the workspace for {business.name}.</p>
      </div>

      {role === "owner" ? (
        <SetupChecklist
          steps={[
            { label: "Create your business", done: true },
            {
              label: "Add your logo",
              done: Boolean(business.logoPath),
              href: `/w/${business.slug}/settings`,
              action: "Add logo",
            },
            {
              label: "Add your products",
              done: (totals?.products ?? 0) > 0,
              href: `/w/${business.slug}/products/import`,
              action: "Import products",
            },
            {
              label: "Style your store",
              done: storefront?.saved ?? false,
              href: `/w/${business.slug}/storefront`,
              action: "Style store",
            },
            {
              label: "Set up checkout",
              done: checkout?.saved ?? false,
              href: `/w/${business.slug}/checkout`,
              action: "Set up checkout",
            },
            {
              label: "Create a price list",
              done: tradeList,
              href: `/w/${business.slug}/price-lists`,
              action: "Add price list",
            },
            {
              label: "Invite your team",
              done: members.length > 1,
              href: `/w/${business.slug}/team`,
              action: "Invite",
            },
          ]}
        />
      ) : null}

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
              <span className="tabular-nums">{formatWhatsapp(business.whatsapp)}</span>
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
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-72 max-w-full" />
        <Skeleton className="h-5 w-56" />
      </div>
      <Skeleton className="h-56 w-full max-w-2xl rounded-lg" />
    </div>
  );
}

export default function OverviewPage(props: PageProps<"/w/[business]">) {
  return (
    <Suspense fallback={<OverviewSkeleton />}>
      <Overview params={props.params} />
    </Suspense>
  );
}
