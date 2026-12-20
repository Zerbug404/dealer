import type { Metadata } from "next";
import { io } from "next/cache";
import { Suspense } from "react";
import { greeting } from "@/lib/time";
import { businessTypeLabels } from "@/modules/accounts/business-types";
import { formatWhatsapp } from "@/modules/accounts/rules";
import { Card, CardBody, CardHeader } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { storeDomain } from "@/lib/site";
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

async function Overview({ params }: { params: PageProps<"/w/[business]">["params"] }) {
  const { business: slug } = await params;
  const { user, business } = await loadWorkspace(slug);
  const firstName = user.name.includes("@") ? "" : user.name.split(/\s+/)[0];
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
