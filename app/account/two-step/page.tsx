import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAdminSession } from "@/lib/auth";
import { safeNextPath, signInPath } from "@/lib/auth-paths";
import { hasAuthenticator } from "@/modules/accounts/two-step";
import { buttonClasses } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { Logo } from "@/ui/logo";
import { Skeleton } from "@/ui/skeleton";
import { CodeForm, SetUpAuthenticator } from "./two-step-forms";

export const metadata: Metadata = {
  title: "Two-step sign-in · DEALER",
  robots: { index: false, follow: false },
};

function Intro({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h1 className="text-title-sm font-semibold text-text">Two-step sign-in</h1>
      <p className="text-body text-text-secondary">{children}</p>
    </div>
  );
}

/** Set up an authenticator app, or enter its code for this session, then go to `next`. */
async function TwoStep({
  searchParams,
}: {
  searchParams: PageProps<"/account/two-step">["searchParams"];
}) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : undefined);
  const session = await getAdminSession();
  const signIn = signInPath(`/account/two-step?next=${encodeURIComponent(next)}`);
  if (!session) redirect(signIn);
  if (session.twoStep) {
    return (
      <>
        <Intro>You entered your code for this session.</Intro>
        <Link href={next} className={buttonClasses()}>
          Continue
        </Link>
      </>
    );
  }
  const ready = await hasAuthenticator();
  if (ready === null) redirect(signIn);
  if (ready) {
    return (
      <>
        <Intro>Enter the 6-digit code from your authenticator app to continue.</Intro>
        <CodeForm next={next} />
      </>
    );
  }
  return (
    <>
      <Intro>
        DEALER staff need a code from an authenticator app, such as Google Authenticator or
        Microsoft Authenticator, to open the admin pages.
      </Intro>
      <SetUpAuthenticator next={next} />
    </>
  );
}

function TwoStepSkeleton() {
  return (
    <div className="flex flex-col gap-5" role="status" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-6 w-44" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-touch w-full" />
    </div>
  );
}

export default function TwoStepPage({ searchParams }: PageProps<"/account/two-step">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardBody className="flex flex-col gap-5">
          <Logo className="self-start text-brand-900" />
          <Suspense fallback={<TwoStepSkeleton />}>
            <TwoStep searchParams={searchParams} />
          </Suspense>
        </CardBody>
      </Card>
    </main>
  );
}
