import { UserCog } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { formatDateTime } from "@/lib/time";
import { accessHref, parseAccessQuery } from "@/modules/admin/list-query";
import { listAccessLog, type AccessRow } from "@/modules/admin/queries";
import { describeAccessChange, type AccessChange } from "@/modules/admin/rules";
import { Badge } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { adminTimeZone, adminTitle, loadAdmin, loadAdminLevel, orNotFound } from "../admin";
import { ListSkeleton, Pager } from "../list-parts";

// Who got or lost admin access (decision 0014). Read-only, for super admins.

export async function generateMetadata(): Promise<Metadata> {
  if ((await loadAdminLevel()) !== "super") notFound();
  return adminTitle("Admin access");
}

const changeBadges: Record<
  AccessChange["change"],
  { label: string; tone: "brand" | "danger" | "neutral" }
> = {
  added: { label: "Added", tone: "brand" },
  changed: { label: "Changed", tone: "neutral" },
  authenticator_changed: { label: "Authenticator", tone: "neutral" },
  removed: { label: "Removed", tone: "danger" },
};

function Entry({ row }: { row: AccessRow }) {
  const { label, tone } = changeBadges[row.change];
  return (
    <li className="flex flex-col gap-2 px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge tone={tone}>{label}</Badge>
        <span className="min-w-0 truncate text-body font-medium text-text">
          <bdi>{row.subjectName}</bdi>
        </span>
        <span className="w-full text-small text-text-secondary tabular-nums sm:ml-auto sm:w-auto">
          {formatDateTime(row.occurredAt, adminTimeZone)}
        </span>
      </div>
      <p className="text-small break-words text-text-secondary">{row.subjectEmail}</p>
      <p className="max-w-prose text-body text-text">{describeAccessChange(row)}</p>
      {row.reason ? (
        <p className="max-w-prose text-body break-words whitespace-pre-line text-text">
          Reason: {row.reason}
        </p>
      ) : null}
      <p className="text-small break-words text-text-secondary">
        {row.actorName ? `By ${row.actorName} · ${row.actorEmail}` : "By hand in the database"}
      </p>
    </li>
  );
}

async function AccessLog({ searchParams }: Pick<PageProps<"/admin/access">, "searchParams">) {
  const { page } = parseAccessQuery(await searchParams);
  const { rows, total } = await orNotFound(listAccessLog(await loadAdmin(), { page }));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Admin access</h1>
        <p className="max-w-prose text-body text-text-secondary">
          Every change to who can use these admin pages, newest first. Only super admins see this.
        </p>
      </div>
      <Card className="overflow-hidden">
        {rows.length > 0 ? (
          <>
            <ul className="divide-y divide-border">
              {rows.map((row) => (
                <Entry key={row.id} row={row} />
              ))}
            </ul>
            <Pager
              page={page}
              shown={rows.length}
              total={total}
              one="change"
              many="changes"
              hrefFor={accessHref}
            />
          </>
        ) : page > 1 ? (
          <EmptyState
            icon={UserCog}
            title="No changes on this page"
            description="Go back to the first page to see the newest."
            action={
              <Link href={accessHref(1)} className={buttonClasses({ variant: "secondary" })}>
                Go to first page
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={UserCog}
            title="No changes yet"
            description="Adding, changing or removing an admin is recorded here."
          />
        )}
      </Card>
    </div>
  );
}

export default function AdminAccessPage({ searchParams }: PageProps<"/admin/access">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <AccessLog searchParams={searchParams} />
    </Suspense>
  );
}
