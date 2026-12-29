import { Store } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { logoUrl } from "@/lib/storage";
import { formatDate } from "@/lib/time";
import { signOut } from "@/modules/accounts/auth-actions";
import { typeInCity } from "@/modules/accounts/business-types";
import { listMyBusinesses, maySetUpStore } from "@/modules/accounts/businesses";
import { demoAccessUntil, listDemos, type DemoBusiness } from "@/modules/demo/queries";
import { Avatar } from "@/ui/avatar";
import { Badge } from "@/ui/badge";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Logo } from "@/ui/logo";
import { Skeleton } from "@/ui/skeleton";
import { OpenDemo, StartAgain } from "./demo-buttons";

// The demo businesses an invited person may explore, each in their own copy (decision 0045).

export const metadata: Metadata = {
  title: "Demo businesses · DEALER",
  robots: { index: false, follow: false },
};

// A person has no time zone of their own; this is the default for businesses.
const day = (date: Date) => formatDate(date, "Asia/Colombo");

const headerAction =
  "inline-flex h-touch items-center rounded-md px-2 text-body font-medium text-text transition-colors hover:bg-muted";

const ways = [
  {
    title: "As the seller",
    text: "Open a dashboard: confirm orders, make bills, change products and prices, read the reports.",
  },
  {
    title: "As a retail customer",
    text: "View a storefront, fill the cart and send an order. It arrives in that demo's dashboard.",
  },
  {
    title: "As a trade buyer",
    text: "Choose “Trade buyer” at the top of a storefront to buy as Nila Stores, a made-up shop.",
  },
];

function Demo({ demo, until }: { demo: DemoBusiness; until: Date }) {
  const copyUntil = demo.copy && demo.copy.until < until ? demo.copy.until : until;
  return (
    <li>
      <Card className="flex h-full flex-col gap-4 p-5">
        <div className="flex items-start gap-3">
          <Avatar name={demo.name} src={logoUrl(demo.logoPath)} shape="square" size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <h3 className="text-body-lg font-semibold break-words text-text">{demo.name}</h3>
            <p className="text-small text-text-secondary">
              {typeInCity(demo.businessType, demo.city)}
            </p>
          </div>
          <Badge tone="outline">Demo</Badge>
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <p className="text-body font-medium text-text">{demo.industry}</p>
          <p className="text-body text-text-secondary">{demo.summary}</p>
        </div>
        <OpenDemo master={demo.id} name={demo.name} />
        {demo.copy ? (
          <div className="flex justify-between gap-x-3 border-t border-border pt-3 max-sm:flex-col max-sm:items-start sm:items-center">
            <p className="text-small text-text-secondary tabular-nums">
              Your copy stays until {day(copyUntil)}
            </p>
            <StartAgain slug={demo.copy.slug} name={demo.name} />
          </div>
        ) : null}
      </Card>
    </li>
  );
}

async function HeaderActions() {
  const user = await requireUser("/demo");
  const own = (await listMyBusinesses(user.id)).some((business) => !business.demo);
  return (
    <div className="-mr-2 ml-auto flex items-center">
      {own ? (
        <Link href="/w" className={headerAction}>
          Workspace
        </Link>
      ) : null}
      <form action={signOut}>
        <button type="submit" className={headerAction}>
          Sign out
        </button>
      </form>
    </div>
  );
}

async function Demos() {
  const user = await requireUser("/demo");
  const [until, demos, maySell, mine] = await Promise.all([
    demoAccessUntil(user.id),
    listDemos(user.id),
    maySetUpStore(user.id),
    listMyBusinesses(user.id),
  ]);
  const own = mine.some((business) => !business.demo);
  if (!until) {
    return (
      <Card>
        <h1 className="sr-only">Demo businesses</h1>
        <EmptyState
          icon={Store}
          title="You have no demo access"
          description={`Demo access is by invitation and ends after some days. You are signed in as ${user.email}.`}
          action={
            <Link href="/w" className={buttonClasses({ variant: "secondary" })}>
              {own ? "Go to your workspace" : "Add your business"}
            </Link>
          }
        />
      </Card>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-2">
        <h1 className="text-title font-semibold text-text">Explore demo businesses</h1>
        <p className="max-w-prose text-body-lg text-text-secondary">
          Made-up businesses with made-up orders. You work in your own copy, so try anything. No
          message, email or payment ever leaves a demo.
        </p>
        <p className="text-body text-text-secondary tabular-nums">
          Your demo access ends on {day(until)}.
        </p>
      </div>
      {maySell ? (
        <Card>
          <CardHeader
            title="Set up your own business"
            description="DEALER invited you to sell. Your real business stays separate from the demos."
          />
          <CardBody>
            <Link href={own ? "/w" : "/w/new"} className={buttonClasses()}>
              {own ? "Go to your workspace" : "Set up your business"}
            </Link>
          </CardBody>
        </Card>
      ) : null}
      <section aria-labelledby="ways" className="flex flex-col gap-3">
        <h2 id="ways" className="text-title-sm font-semibold text-text">
          Three ways to look around
        </h2>
        <ul className="grid gap-4 sm:grid-cols-3">
          {ways.map((way) => (
            <li key={way.title} className="flex flex-col gap-1 border-l-2 border-brand-600 pl-3">
              <p className="text-body font-medium text-text">{way.title}</p>
              <p className="text-body text-text-secondary">{way.text}</p>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby="demos" className="flex flex-col gap-3">
        <h2 id="demos" className="text-title-sm font-semibold text-text">
          Choose a business
        </h2>
        {demos.length > 0 ? (
          <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {demos.map((demo) => (
              <Demo key={demo.id} demo={demo} until={until} />
            ))}
          </ul>
        ) : (
          <Card>
            <EmptyState
              icon={Store}
              title="No demos right now"
              description="DEALER has switched them off for the moment. Try again later."
            />
          </Card>
        )}
      </section>
    </>
  );
}

export default function DemoPage() {
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 w-full max-w-content items-center gap-2 px-4 lg:px-6">
          <Link href="/" className="inline-flex h-touch items-center text-brand-900">
            <Logo />
          </Link>
          <Suspense fallback={<Skeleton className="ml-auto h-6 w-32" />}>
            <HeaderActions />
          </Suspense>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-content flex-1 flex-col gap-8 px-4 py-6 lg:px-6 lg:py-8">
        <Suspense
          fallback={
            <div
              role="status"
              aria-busy="true"
              aria-label="Loading demos"
              className="flex flex-col gap-4"
            >
              <Skeleton className="h-9 w-72 max-w-full" />
              <Skeleton className="h-6 w-full max-w-prose" />
              <Skeleton className="h-96 w-full rounded-lg" />
            </div>
          }
        >
          <Demos />
        </Suspense>
      </main>
    </div>
  );
}
