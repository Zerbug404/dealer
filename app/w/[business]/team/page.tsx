import type { Metadata } from "next";
import { Suspense } from "react";
import { formatDate, formatDateTime } from "@/lib/time";
import { listMembers, listPendingInvitations } from "@/modules/accounts/team";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Page, PageColumn, PageHeader, PageSkeleton } from "@/ui/page";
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
    <Page>
      {tabbed ? (
        <SettingsHeader slug={business.slug} tab="team" />
      ) : (
        <PageHeader
          title="Team"
          description={
            isOwner
              ? "Owners can change everything. Staff can order and see purchases."
              : "People who work in this business."
          }
        />
      )}
      <PageColumn>
        {isOwner && !business.demo ? (
          <Card>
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

        {business.demo ? (
          <p className="text-body text-text-secondary">
            A demo is yours alone, so nobody can be invited to it. In your own business you add your
            team here.
          </p>
        ) : null}
        <Card>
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
          <Card>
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
      </PageColumn>
    </Page>
  );
}

function TeamSkeleton() {
  return (
    <PageSkeleton label="Loading team">
      <PageColumn>
        <Skeleton className="h-48 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </PageColumn>
    </PageSkeleton>
  );
}

export default function TeamPage(props: PageProps<"/w/[business]/team">) {
  return (
    <Suspense fallback={<TeamSkeleton />}>
      <Team params={props.params} />
    </Suspense>
  );
}
