import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { storeReturnPath } from "@/lib/auth-paths";
import { signOut } from "@/modules/accounts/auth-actions";
import { Button, buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { Skeleton } from "@/ui/skeleton";
import { CreateBusinessForm } from "./create-business-form";

export const metadata: Metadata = { title: "Create your business · DEALER" };

async function SignedInAs() {
  const user = await requireUser("/w/new");
  return (
    <form
      action={signOut}
      className="flex flex-wrap items-center justify-center gap-x-2 text-small"
    >
      <span className="break-all text-text-secondary">Signed in as {user.email}</span>
      <Link
        href="/account/purchases"
        className={buttonClasses({ variant: "ghost", className: "px-2" })}
      >
        Your purchases
      </Link>
      <Button type="submit" variant="ghost" className="px-2">
        Sign out
      </Button>
    </form>
  );
}

function FormSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-hidden>
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="flex flex-col gap-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-touch w-full sm:h-10" />
        </div>
      ))}
      <Skeleton className="h-touch w-full" />
    </div>
  );
}

export default function CreateBusinessPage({ searchParams }: PageProps<"/w/new">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-12">
      <Card className="w-full max-w-lg">
        <CardBody className="flex flex-col gap-6">
          <div className="flex flex-col gap-1">
            <h1 className="text-title-sm font-semibold">Create your business</h1>
            <p className="text-body text-text-secondary">
              This sets up your workspace and your store. It takes about a minute.
            </p>
          </div>
          <Suspense fallback={<FormSkeleton />}>
            <SignedInGate searchParams={searchParams} />
          </Suspense>
        </CardBody>
      </Card>
      <Suspense fallback={<Skeleton className="h-6 w-64" />}>
        <SignedInAs />
      </Suspense>
    </main>
  );
}

/** Renders the form only for a signed-in user; anyone else goes to sign in. */
async function SignedInGate({
  searchParams,
}: {
  searchParams: PageProps<"/w/new">["searchParams"];
}) {
  const { next } = await searchParams;
  const back = storeReturnPath(typeof next === "string" ? next : undefined);
  await requireUser(back ? `/w/new?next=${encodeURIComponent(back)}` : "/w/new");
  return <CreateBusinessForm next={back} />;
}
