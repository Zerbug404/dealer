import type { Metadata } from "next";
import { Suspense } from "react";
import { formatDate, formatDateTime } from "@/lib/time";
import { listMembers, listPendingInvitations } from "@/modules/accounts/team";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { SettingsHeader } from "../settings/settings-header";
import { loadWorkspace } from "../workspace";
import { InviteForm } from "./invite-form";
import { MemberList } from "./member-list";
import { PendingLinks } from "./pending-links";

export const metadata: Metadata = { title: "Team · DEALER" };

async function Team({ params }: { params: PageProps<"/w/[business]/team">["params"] }) {
  const { business: slug } = await params;
  const { user, role, business } = await loadWorkspace(slug);
  const isOwner = role === "owner";
  const sells = business.storeState !== "none";
  // For an owner who sells, the team is a tab of Settings. Staff have no settings, and a
  // business that only buys keeps Team in its short menu.
  const tabbed = isOwner && sells;
  const [members, pending] = await Promise.all([
    listMembers(business.id, user.id),
    isOwner ? listPendingInvitations(business.id, user.id) : Promise.resolve([]),
  ]);

  return (
    <div className="flex flex-col gap-6">
      {tabbed ? <SettingsHeader slug={business.slug} tab="team" /> : null}
      <div className="flex flex-col gap-1">
        {tabbed ? null : <h1 className="text-title font-semibold text-text">Team</h1>}
        <p className="text-body text-text-secondary">
          {isOwner
            ? sells
              ? "Owners can change everything. Staff manage products and orders."
              : "Owners can change everything. Staff can order and see purchases."
            : "People who work in this business."}
        </p>
      </div>

      {isOwner ? (
        <Card className="max-w-3xl">
          <CardHeader
            title="Invite someone"
            description="Create a link and send it to one person. It works once."
          />
          <CardBody>
            <InviteForm
              slug={business.slug}
              sells={sells}
              businessName={business.name}
              timeZone={business.timeZone}
              liveLinkIds={pending.map((link) => link.id)}
            />
          </CardBody>
        </Card>
      ) : null}

      <Card className="max-w-3xl">
        <CardHeader
          title="Members"
          description={
            <span className="tabular-nums">
              {members.length} {members.length === 1 ? "person" : "people"}
            </span>
          }
        />
        <CardBody>
          <MemberList
            slug={business.slug}
            currentUserId={user.id}
            canRemove={isOwner}
            members={members.map((member) => ({
              userId: member.userId,
              name: member.name || member.email || "Unnamed member",
              email: member.email,
              avatarUrl: member.avatarUrl,
              role: member.role,
              joined: formatDate(member.joinedAt, business.timeZone),
            }))}
          />
        </CardBody>
      </Card>

      {isOwner && pending.length > 0 ? (
        <Card className="max-w-3xl">
          <CardHeader
            title="Unused invite links"
            description="Revoke a link if it went to the wrong person."
          />
          <CardBody>
            <PendingLinks
              slug={business.slug}
              links={pending.map((link) => ({
                id: link.id,
                role: link.role,
                created: formatDateTime(link.createdAt, business.timeZone),
                expires: formatDateTime(link.expiresAt, business.timeZone),
              }))}
            />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function TeamSkeleton() {
  return (
    <div className="flex flex-col gap-6" aria-busy="true">
      <div className="flex flex-col gap-2">
        <Skeleton className="h-9 w-32" />
        <Skeleton className="h-5 w-80 max-w-full" />
      </div>
      <Skeleton className="h-48 w-full max-w-3xl rounded-lg" />
      <Skeleton className="h-64 w-full max-w-3xl rounded-lg" />
    </div>
  );
}

export default function TeamPage(props: PageProps<"/w/[business]/team">) {
  return (
    <Suspense fallback={<TeamSkeleton />}>
      <Team params={props.params} />
    </Suspense>
  );
}
