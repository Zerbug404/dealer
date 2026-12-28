import { MailPlus } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { formatDate } from "@/lib/time";
import { invitationsHref, parseInvitationQuery } from "@/modules/admin/list-query";
import { listInvitations, type InvitationRow } from "@/modules/admin/queries";
import { Badge } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { adminTimeZone, adminTitle, loadAdmin, orNotFound } from "../admin";
import { ListSkeleton, Pager } from "../list-parts";
import { InviteSellerForm, WithdrawInvitation } from "./invite-seller-form";

export const generateMetadata = () => adminTitle("Invitations");

const day = (date: Date) => formatDate(date, adminTimeZone);

function Invitation({ row, canWithdraw }: { row: InvitationRow; canWithdraw: boolean }) {
  const open = !row.usedAt && !row.withdrawnAt;
  return (
    <li className="flex min-h-16 items-center gap-4 px-4 py-3 sm:px-5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-body wrap-anywhere text-text">{row.email}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-text-secondary">
          <Badge tone={open ? "warning" : row.usedAt ? "brand" : "neutral"}>
            {open ? "Not used yet" : row.usedAt ? "Used" : "Withdrawn"}
          </Badge>
          <span className="tabular-nums">
            {row.usedAt
              ? `Used ${day(row.usedAt)}`
              : row.withdrawnAt
                ? `Withdrawn ${day(row.withdrawnAt)}`
                : `Invited ${day(row.createdAt)}`}
          </span>
          {row.businessId ? (
            <Link
              href={`/admin/businesses/${row.businessId}`}
              className="inline-flex min-h-touch max-w-full items-center font-medium text-accent underline-offset-4 hover:underline sm:min-h-6"
            >
              <bdi className="truncate">{row.businessName}</bdi>
            </Link>
          ) : null}
        </span>
      </div>
      {open && canWithdraw ? <WithdrawInvitation id={row.id} email={row.email} /> : null}
    </li>
  );
}

async function Invitations({
  searchParams,
}: Pick<PageProps<"/admin/invitations">, "searchParams">) {
  const { page } = parseInvitationQuery(await searchParams);
  const session = await loadAdmin();
  const { rows, total, canInvite } = await orNotFound(listInvitations(session, { page }));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Invitations</h1>
        <p className="max-w-prose text-body text-text-secondary">
          Only people invited here can set up a store. Buyers and invited staff need no invitation.
        </p>
      </div>
      {canInvite ? (
        <Card>
          <CardHeader
            title="Invite a seller"
            description="DEALER does not email them. Tell them to sign in with this Google account."
          />
          <CardBody>
            <InviteSellerForm />
          </CardBody>
        </Card>
      ) : null}
      <Card className="overflow-hidden">
        {rows.length > 0 ? (
          <>
            <ul className="divide-y divide-border" aria-label="Invitations">
              {rows.map((row) => (
                <Invitation key={row.id} row={row} canWithdraw={canInvite} />
              ))}
            </ul>
            <Pager
              page={page}
              shown={rows.length}
              total={total}
              one="invitation"
              many="invitations"
              hrefFor={invitationsHref}
            />
          </>
        ) : page > 1 ? (
          <EmptyState
            icon={MailPlus}
            title="No invitations on this page"
            description="Go back to the first page to see them."
            action={
              <Link href={invitationsHref(1)} className={buttonClasses({ variant: "secondary" })}>
                Go to first page
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={MailPlus}
            title="No invitations yet"
            description="Sellers you invite appear here, with the store they set up."
          />
        )}
      </Card>
    </div>
  );
}

export default function InvitationsPage({ searchParams }: PageProps<"/admin/invitations">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Invitations searchParams={searchParams} />
    </Suspense>
  );
}
