import { ChevronLeft, ExternalLink } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { cn } from "@/lib/cn";
import { storePath } from "@/lib/store-path";
import { formatDate, formatDateTime } from "@/lib/time";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { businessTypeLabels, type BusinessType } from "@/modules/accounts/business-types";
import { auditHref } from "@/modules/admin/list-query";
import { getBusinessForAdmin } from "@/modules/admin/queries";
import { Badge } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { adminTimeZone, adminTitle, loadAdmin, orNotFound } from "../../admin";
import { count, StatusBadge, StoreStateBadge } from "../../list-parts";
import { StatusDialog } from "./status-dialog";
import { CloseStore, ReviewStore } from "./store-decision";

export const generateMetadata = () => adminTitle("Business");

function Detail({
  label,
  wide,
  children,
}: {
  label: string;
  /** The whole row on phones. */
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", wide && "max-sm:col-span-2")}>
      <dt className="text-small text-text-secondary">{label}</dt>
      <dd className="text-body break-words text-text tabular-nums">{children}</dd>
    </div>
  );
}

type AdminBusiness = Awaited<ReturnType<typeof getBusinessForAdmin>>;

/** What to decide about the store now, and the last answer. Nothing while suspended. */
function StoreApproval({ business }: { business: AdminBusiness }) {
  const { id, name, slug, storeState, storeRequestedAt, storeDecidedAt, storeMessage } = business;
  if (business.status !== "active" || storeState === "none") return null;
  const when = (date: Date | null) => (date ? formatDateTime(date, adminTimeZone) : "");
  const text = {
    closed: storeDecidedAt
      ? `Closed by DEALER on ${when(storeDecidedAt)}.`
      : "The owner has not asked to open it yet.",
    waiting: `The owner asked to open it on ${when(storeRequestedAt)}.`,
    open: storeDecidedAt ? `Opened on ${when(storeDecidedAt)}.` : "Buyers can see it and order.",
    declined: `Declined on ${when(storeDecidedAt)}. The owner can ask again.`,
  }[storeState];
  const seen = storeState === "waiting" || storeState === "open";
  return (
    <Card>
      <CardHeader title="Store opening" description={text} />
      <CardBody className="flex flex-col gap-4 empty:pt-0">
        {storeMessage ? (
          <p className="max-w-prose text-body break-words whitespace-pre-line text-text">
            <span className="text-text-secondary">Message to the owner: </span>
            {storeMessage}
          </p>
        ) : null}
        {seen ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {business.canDecide && storeState === "waiting" ? (
              <ReviewStore businessId={id} name={name} />
            ) : null}
            {
              <a
                href={storePath(slug)}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClasses({ variant: "secondary" })}
              >
                <ExternalLink aria-hidden strokeWidth={1.5} />
                {storeState === "open" ? "View store" : "Preview store"}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            }
            {business.canDecide && storeState === "open" ? (
              <CloseStore businessId={id} name={name} />
            ) : null}
          </div>
        ) : null}
      </CardBody>
    </Card>
  );
}

async function BusinessDetail({ params }: Pick<PageProps<"/admin/businesses/[id]">, "params">) {
  const { id } = await params;
  const session = await loadAdmin();
  const business = await orNotFound(getBusinessForAdmin(session, id));
  const type = businessTypeLabels[business.businessType as BusinessType] ?? business.businessType;
  // An admin sees what buyers see, and a store that waits for them.
  const visible =
    business.status === "active" &&
    (business.storeState === "open" || business.storeState === "waiting");
  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/businesses"
        className="inline-flex min-h-touch items-center gap-1 self-start text-body text-text-secondary hover:text-text sm:min-h-0"
      >
        <ChevronLeft aria-hidden className="size-4" strokeWidth={1.5} />
        Businesses
      </Link>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-2">
          <h1 className="text-title font-semibold break-words text-text">
            <bdi>{business.name}</bdi>
          </h1>
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={business.status} />
            <StoreStateBadge state={business.storeState} />
          </div>
        </div>
        <div className="flex flex-col gap-3 sm:shrink-0 sm:flex-row">
          <Link
            href={auditHref({ businessId: business.id, page: 1 })}
            className={buttonClasses({ variant: "ghost" })}
          >
            View audit log
          </Link>
          {business.canDecide ? (
            <StatusDialog businessId={business.id} name={business.name} status={business.status} />
          ) : null}
        </div>
      </div>
      <StoreApproval business={business} />
      <Card>
        <CardHeader title="Details" />
        <CardBody>
          <dl className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            <Detail label="Store">
              {visible ? (
                <a
                  href={storePath(business.slug)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex max-w-full items-center gap-1 text-accent underline-offset-4 hover:underline"
                >
                  <span className="truncate">/{business.slug}</span>
                  <ExternalLink aria-hidden className="size-4 shrink-0" strokeWidth={1.5} />
                  <span className="sr-only">(opens in a new tab)</span>
                </a>
              ) : business.storeState === "none" ? (
                "None, buying only"
              ) : (
                `/${business.slug}`
              )}
            </Detail>
            <Detail label="WhatsApp">
              {business.whatsapp ? formatWhatsapp(business.whatsapp) : "Not given"}
            </Detail>
            <Detail label="Type">{type}</Detail>
            <Detail label="City">{business.city || "Not given"}</Detail>
            <Detail label="Created">{formatDate(business.createdAt, adminTimeZone)}</Detail>
            <Detail label="Products">{count.format(business.products)}</Detail>
            <Detail label="Orders">{count.format(business.orders)}</Detail>
            <Detail label="Bills">{count.format(business.bills)}</Detail>
            <Detail label="Last order" wide>
              {business.lastOrderAt
                ? formatDateTime(business.lastOrderAt, adminTimeZone)
                : "No orders yet"}
            </Detail>
          </dl>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Team" />
        <ul className="mt-4 divide-y divide-border border-t border-border">
          {business.members.map((member) => (
            <li
              key={member.userId}
              className="flex items-center justify-between gap-4 px-5 py-3 sm:px-6"
            >
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-body text-text">{member.name}</span>
                <span className="truncate text-small text-text-secondary">{member.email}</span>
              </span>
              <Badge tone={member.role === "owner" ? "brand" : "neutral"}>
                {member.role === "owner" ? "Owner" : "Staff"}
              </Badge>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-5 w-24" />
      <Skeleton className="h-9 w-64 max-w-full" />
      <Skeleton className="h-48 w-full rounded-lg" />
      <Skeleton className="h-32 w-full rounded-lg" />
    </div>
  );
}

export default function AdminBusinessPage({ params }: PageProps<"/admin/businesses/[id]">) {
  return (
    <Suspense fallback={<DetailSkeleton />}>
      <BusinessDetail params={params} />
    </Suspense>
  );
}
