import { ScrollText } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { formatDateTime } from "@/lib/time";
import { auditHref, parseAuditQuery } from "@/modules/admin/list-query";
import { getBusinessForAdmin, listAuditLog, type AuditRow } from "@/modules/admin/queries";
import type { AuditAction } from "@/modules/admin/rules";
import { Badge } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { adminTimeZone, adminTitle, loadAdmin, orNotFound } from "../admin";
import { ListSkeleton, Pager } from "../list-parts";

export const generateMetadata = () => adminTitle("Audit log");

const actionLabels: Record<AuditAction, string> = {
  business_suspended: "Suspended",
  business_restored: "Restored",
  store_opened: "Store opened",
  demo_changed: "Demo changed",
  store_declined: "Store declined",
  store_closed: "Store closed",
};
const badActions: AuditAction[] = ["business_suspended", "store_declined", "store_closed"];

function Entry({ row }: { row: AuditRow }) {
  return (
    <li className="flex flex-col gap-2 px-4 py-4 sm:px-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Badge tone={badActions.includes(row.action) ? "danger" : "brand"}>
          {actionLabels[row.action]}
        </Badge>
        <Link
          href={
            row.action === "demo_changed" ? "/admin/demos" : `/admin/businesses/${row.businessId}`
          }
          className="min-w-0 truncate text-body font-medium text-accent underline-offset-4 hover:underline"
        >
          <bdi>{row.businessName}</bdi>
        </Link>
        <span className="w-full text-small text-text-secondary tabular-nums sm:ml-auto sm:w-auto">
          {formatDateTime(row.occurredAt, adminTimeZone)}
        </span>
      </div>
      <p className="max-w-prose text-body break-words whitespace-pre-line text-text">
        {row.reason}
      </p>
      <p className="text-small break-words text-text-secondary">
        {row.actorName} · {row.actorEmail}
      </p>
    </li>
  );
}

async function AuditLog({ searchParams }: Pick<PageProps<"/admin/audit">, "searchParams">) {
  const query = parseAuditQuery(await searchParams);
  const session = await loadAdmin();
  const [{ rows, total }, business] = await orNotFound(
    Promise.all([
      listAuditLog(session, query),
      query.businessId ? getBusinessForAdmin(session, query.businessId) : null,
    ]),
  );
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Audit log</h1>
        <p className="max-w-prose text-body break-words text-text-secondary">
          {business
            ? `Admin actions on ${business.name}, newest first.`
            : "Every admin action, newest first. Open a business to see only its own."}
        </p>
        {business ? (
          <Link
            href={auditHref({ businessId: null, page: 1 })}
            className={buttonClasses({ variant: "secondary", className: "mt-2 self-start" })}
          >
            Show all businesses
          </Link>
        ) : null}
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
              page={query.page}
              shown={rows.length}
              total={total}
              one="action"
              many="actions"
              hrefFor={(page) => auditHref({ ...query, page })}
            />
          </>
        ) : query.page > 1 ? (
          <EmptyState
            icon={ScrollText}
            title="No actions on this page"
            description="Go back to the first page to see the newest."
            action={
              <Link
                href={auditHref({ ...query, page: 1 })}
                className={buttonClasses({ variant: "secondary" })}
              >
                Go to first page
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={ScrollText}
            title="No actions yet"
            description="Suspending a business or opening a store is recorded here, with who did it and why."
          />
        )}
      </Card>
    </div>
  );
}

export default function AuditLogPage({ searchParams }: PageProps<"/admin/audit">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <AuditLog searchParams={searchParams} />
    </Suspense>
  );
}
