import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { storeReturnPath } from "@/lib/auth-paths";
import { signOut } from "@/modules/accounts/auth-actions";
import { AuthFrame } from "@/ui/auth-frame";
import { Button, buttonClasses } from "@/ui/button";
import { Skeleton } from "@/ui/skeleton";
import { CreateBusinessForm } from "./create-business-form";

export const metadata: Metadata = { title: "Create your business · DEALER" };

async function SignedInAs() {
  const user = await requireUser("/w/new");
  return (
    <form action={signOut} className="flex flex-wrap items-center text-small">
      <span className="break-all text-text-secondary">Signed in as {user.email}</span>
      <Link href="/account/purchases" className={buttonClasses({ variant: "ghost" })}>
        Your purchases
      </Link>
      <Button type="submit" variant="ghost">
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
    <AuthFrame>
      <h1>Create your business</h1>
      <p className="mb-8 text-text-secondary">
        This sets up your workspace and your store. It takes about a minute.
      </p>
      <Suspense fallback={<FormSkeleton />}>
        <SignedInGate searchParams={searchParams} />
      </Suspense>
      <div className="mt-6">
        <Suspense fallback={<Skeleton className="h-6 w-64" />}>
          <SignedInAs />
        </Suspense>
      </div>
    </AuthFrame>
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
