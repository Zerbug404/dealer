import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { adminPageSize } from "@/modules/admin/queries";
import type { StoreState } from "@/modules/accounts/schema";
import type { BusinessStatus } from "@/modules/admin/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Skeleton } from "@/ui/skeleton";

export const count = new Intl.NumberFormat("en-US");

export function StatusBadge({ status }: { status: BusinessStatus }) {
  return status === "active" ? (
    <Badge tone="brand">Active</Badge>
  ) : (
    <Badge tone="danger">Suspended</Badge>
  );
}

const storeStates: Record<StoreState, { label: string; tone: BadgeTone }> = {
  none: { label: "Buying only", tone: "neutral" },
  closed: { label: "Store closed", tone: "neutral" },
  waiting: { label: "Store waiting", tone: "warning" },
  open: { label: "Store open", tone: "brand" },
  declined: { label: "Store declined", tone: "danger" },
};

export function StoreStateBadge({ state }: { state: StoreState }) {
  const { label, tone } = storeStates[state];
  return <Badge tone={tone}>{label}</Badge>;
}

/** What tells one row from another: the store address, or that there is none. */
export const storeAddress = (slug: string, state: StoreState) =>
  state === "none" ? "No store address" : `/${slug}`;

function PageLink({ href, next }: { href: string; next: boolean }) {
  const Icon = next ? ChevronRight : ChevronLeft;
  return (
    <Link
      href={href}
      aria-label={next ? "Next page" : "Previous page"}
      className={buttonClasses({ variant: "secondary", className: "w-touch px-0 sm:w-10" })}
    >
      <Icon aria-hidden strokeWidth={1.5} />
    </Link>
  );
}

/** "Showing 1–25 of 60 businesses" with links to the pages around this one. */
export function Pager({
  page,
  shown,
  total,
  one,
  many,
  hrefFor,
}: {
  page: number;
  shown: number;
  total: number;
  one: string;
  many: string;
  hrefFor: (page: number) => string;
}) {
  const first = (page - 1) * adminPageSize + 1;
  return (
    <div className="flex min-h-touch items-center justify-end gap-2 border-t border-border px-4 py-3 sm:px-5">
      <span className="mr-auto text-body text-text-secondary tabular-nums">
        Showing {count.format(first)}–{count.format(first + shown - 1)} of {count.format(total)}{" "}
        {total === 1 ? one : many}
      </span>
      {page > 1 ? <PageLink href={hrefFor(page - 1)} next={false} /> : null}
      {page * adminPageSize < total ? <PageLink href={hrefFor(page + 1)} next /> : null}
    </div>
  );
}

export function ListSkeleton({ search }: { search?: boolean }) {
  return (
    <div className="flex flex-col gap-6" role="status" aria-busy="true" aria-label="Loading">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      {search ? <Skeleton className="h-touch w-full max-w-md rounded-md" /> : null}
      <div className="flex flex-col gap-2">
        <Skeleton className="h-12 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
        <Skeleton className="h-16 w-full rounded-lg" />
      </div>
    </div>
  );
}
