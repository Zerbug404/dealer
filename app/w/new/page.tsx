import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { requireUser } from "@/lib/auth";
import { storeReturnPath } from "@/lib/auth-paths";
import { signOut } from "@/modules/accounts/auth-actions";
import { maySetUpStore } from "@/modules/accounts/businesses";
import { AuthFrame } from "@/ui/auth-frame";
import { Button, buttonClasses } from "@/ui/button";
import { Skeleton } from "@/ui/skeleton";
import { BuyingBusinessForm } from "./buying-business-form";
import { CreateBusinessForm } from "./create-business-form";

export const metadata: Metadata = { title: "Add your business · Dealer" };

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
      <Skeleton className="h-9 w-64 max-w-full" />
      <Skeleton className="mb-3 h-5 w-full" />
      {Array.from({ length: 3 }, (_, index) => (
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

/**
 * The form for the signed-in person: a store for someone DEALER invited to sell, a business
 * that only buys for everyone else (decision 0032). Anyone signed out goes to sign in.
 */
async function SignedInGate({
  searchParams,
}: {
  searchParams: PageProps<"/w/new">["searchParams"];
}) {
  const { next } = await searchParams;
  const back = storeReturnPath(typeof next === "string" ? next : undefined);
  const user = await requireUser(back ? `/w/new?next=${encodeURIComponent(back)}` : "/w/new");
  if (await maySetUpStore(user.id)) {
    return (
      <>
        <h1>Create your business</h1>
        <p className="mb-8 text-text-secondary">
          This sets up your workspace and your store. It takes about a minute.
        </p>
        <CreateBusinessForm next={back} />
      </>
    );
  }
  return (
    <>
      <h1>Add your business</h1>
      <p className="mb-8 text-text-secondary">
        Buy from stores on DEALER as your business and ask them for business pricing. It is free.
        Selling is by invitation for now.
      </p>
      <BuyingBusinessForm next={back} />
    </>
  );
}
