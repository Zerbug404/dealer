import { Presentation } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";
import { emailConfigured } from "@/lib/email";
import { storePath } from "@/lib/store-path";
import { formatDate, formatDateTime } from "@/lib/time";
import { demosHref, parseDemoQuery } from "@/modules/admin/list-query";
import { listDemoAccess, type DemoAccessRow, type DemoTemplate } from "@/modules/admin/queries";
import { demoAccessState, type DemoAccessState } from "@/modules/demo/rules";
import { Badge, type BadgeTone } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { adminTimeZone, adminTitle, loadAdmin, orNotFound } from "../admin";
import { ListSkeleton, Pager } from "../list-parts";
import { ClearDemos, DemoSwitches, GiveAccessForm, SendInvitation } from "./demo-controls";

// Who may use the demo businesses, and which are on offer (decision 0045).

export const generateMetadata = () => adminTitle("Demos");

const day = (date: Date) => formatDate(date, adminTimeZone);
const count = (value: number, one: string, many: string) =>
  `${value.toLocaleString("en-US")} ${value === 1 ? one : many}`;

const states: Record<DemoAccessState, { label: string; tone: BadgeTone }> = {
  active: { label: "Active", tone: "brand" },
  expired: { label: "Expired", tone: "neutral" },
  ended: { label: "Ended", tone: "neutral" },
};

function Demo({ demo, canManage }: { demo: DemoTemplate; canManage: boolean }) {
  return (
    <li className="flex flex-col gap-x-6 gap-y-2 px-4 py-3 sm:px-5 lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-body font-medium break-words text-text">{demo.name}</span>
        <span className="flex flex-wrap items-center gap-x-3 text-small text-text-secondary">
          <span>{demo.industry}</span>
          <span className="tabular-nums">{count(demo.copies, "copy in use", "copies in use")}</span>
          {demo.isPublic ? (
            <Link
              href={storePath(demo.slug)}
              className="inline-flex min-h-touch items-center font-medium text-accent underline-offset-4 hover:underline sm:min-h-6"
            >
              Open store
            </Link>
          ) : null}
        </span>
      </div>
      {canManage ? (
        <DemoSwitches demo={demo} />
      ) : (
        <span className="flex gap-2">
          <Badge tone={demo.available ? "brand" : "neutral"}>
            {demo.available ? "On offer" : "Off"}
          </Badge>
          {demo.isPublic ? <Badge tone="warning">Public store</Badge> : null}
        </span>
      )}
    </li>
  );
}

function Person({ row, canManage, now }: { row: DemoAccessRow; canManage: boolean; now: Date }) {
  const state = demoAccessState(row, now);
  return (
    <li className="flex flex-col gap-x-4 gap-y-1 px-4 py-3 sm:px-5 lg:flex-row lg:items-center">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-body wrap-anywhere text-text">{row.email}</span>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-text-secondary tabular-nums">
          <Badge tone={states[state].tone}>{states[state].label}</Badge>
          <span>
            {row.endedAt
              ? `Ended ${day(row.endedAt)}`
              : `${state === "active" ? "Until" : "Ended"} ${day(row.expiresAt)}`}
          </span>
          <span>
            {row.lastOpenedAt
              ? `${count(row.opens, "demo opened", "demos opened")}, last ${formatDateTime(row.lastOpenedAt, adminTimeZone)}`
              : "No demo opened yet"}
          </span>
        </span>
      </div>
      {canManage && !row.endedAt ? (
        <div className="-ml-3 flex flex-wrap lg:ml-0">
          {state === "active" && emailConfigured() ? (
            <SendInvitation id={row.id} email={row.email} />
          ) : null}
          {row.copies > 0 ? <ClearDemos id={row.id} email={row.email} end={false} /> : null}
          <ClearDemos id={row.id} email={row.email} end />
        </div>
      ) : null}
    </li>
  );
}

async function Demos({ searchParams }: Pick<PageProps<"/admin/demos">, "searchParams">) {
  const { page } = parseDemoQuery(await searchParams);
  const session = await loadAdmin();
  const { templates, people, total, canManage } = await orNotFound(
    listDemoAccess(session, { page }),
  );
  const now = new Date();
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Demos</h1>
        <p className="max-w-prose text-body text-text-secondary">
          Made-up businesses people can try. Each person works in their own copy, which closes after
          14 days, or when their access ends if that is sooner. Demo figures never count in the
          totals of real businesses.
        </p>
      </div>
      {canManage ? (
        <Card>
          <CardHeader
            title="Give demo access"
            description="They see the demos after signing in with this Google account. This does not let them set up a store."
          />
          <CardBody>
            <GiveAccessForm canEmail={emailConfigured()} />
          </CardBody>
        </Card>
      ) : null}
      <Card className="overflow-hidden">
        <CardHeader title="People" description="Ending access also deletes the person's copies." />
        {people.length > 0 ? (
          <>
            <ul className="mt-4 divide-y divide-border border-t border-border" aria-label="People">
              {people.map((row) => (
                <Person key={row.id} row={row} canManage={canManage} now={now} />
              ))}
            </ul>
            <Pager
              page={page}
              shown={people.length}
              total={total}
              one="person"
              many="people"
              hrefFor={demosHref}
            />
          </>
        ) : page > 1 ? (
          <EmptyState
            icon={Presentation}
            title="Nobody on this page"
            description="Go back to the first page to see them."
            action={
              <Link href={demosHref(1)} className={buttonClasses({ variant: "secondary" })}>
                Go to first page
              </Link>
            }
          />
        ) : (
          <EmptyState
            icon={Presentation}
            title="Nobody has demo access yet"
            description="People you give access appear here, with how much they use it."
          />
        )}
      </Card>
      <Card className="overflow-hidden">
        <CardHeader
          title="Demo businesses"
          description="“On offer” lets people open new copies. “Public store” lets anyone with the link look at the example store, without ordering."
        />
        {templates.length > 0 ? (
          <ul
            className="mt-4 divide-y divide-border border-t border-border"
            aria-label="Demo businesses"
          >
            {templates.map((demo) => (
              <Demo key={demo.id} demo={demo} canManage={canManage} />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={Presentation}
            title="No demo businesses are loaded"
            description="They are loaded by a script. See docs/demo.md in the code."
          />
        )}
      </Card>
    </div>
  );
}

export default function DemosPage({ searchParams }: PageProps<"/admin/demos">) {
  return (
    <Suspense fallback={<ListSkeleton />}>
      <Demos searchParams={searchParams} />
    </Suspense>
  );
}
