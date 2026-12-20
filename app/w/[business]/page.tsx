import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/modules/accounts/auth-actions";
import { listMyBusinesses } from "@/modules/accounts/businesses";
import { Button } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";

export const metadata: Metadata = { title: "Workspace · DEALER" };

// Ticket 6 replaces this page with the workspace frame and the Overview.
async function Business({ params }: { params: PageProps<"/w/[business]">["params"] }) {
  const { business: slug } = await params;
  const user = await requireUser(`/w/${encodeURIComponent(slug)}`);
  const business = (await listMyBusinesses(user.id)).find((item) => item.slug === slug);
  // Suspended businesses are closed to members until platform admin restores them.
  if (!business || business.status !== "active") notFound();

  return (
    <CardBody className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title-sm font-semibold break-words">{business.name}</h1>
        <p className="text-body text-text-secondary">
          Store address <span className="font-mono break-all text-text">/s/{business.slug}</span>
        </p>
      </div>
      <form action={signOut}>
        <Button type="submit" variant="secondary" className="w-full">
          Sign out
        </Button>
      </form>
    </CardBody>
  );
}

export default function BusinessHome(props: PageProps<"/w/[business]">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <Suspense
          fallback={
            <CardBody className="flex flex-col gap-3">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-5 w-56" />
              <Skeleton className="h-touch w-full sm:h-10" />
            </CardBody>
          }
        >
          <Business params={props.params} />
        </Suspense>
      </Card>
    </main>
  );
}
