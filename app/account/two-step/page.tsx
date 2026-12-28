import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getAdminSession } from "@/lib/auth";
import { safeNextPath, signInPath } from "@/lib/auth-paths";
import { hasAuthenticator } from "@/modules/accounts/two-step";
import { AuthFrame } from "@/ui/auth-frame";
import { buttonClasses } from "@/ui/button";
import { Skeleton } from "@/ui/skeleton";
import { CodeForm, SetUpAuthenticator } from "./two-step-forms";

export const metadata: Metadata = {
  title: "Two-step sign-in · DEALER",
  robots: { index: false, follow: false },
};

function Intro({ children }: { children: React.ReactNode }) {
  return (
    <>
      <h1>Two-step sign-in</h1>
      <p className="mb-8 text-text-secondary">{children}</p>
    </>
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
        <Link href={next} className={buttonClasses({ size: "lg", className: "w-full" })}>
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
      <Skeleton className="h-10 w-64 max-w-full lg:h-28" />
      <Skeleton className="mb-3 h-12 w-full" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-touch w-full" />
    </div>
  );
}

export default function TwoStepPage({ searchParams }: PageProps<"/account/two-step">) {
  return (
    <AuthFrame>
      <Suspense fallback={<TwoStepSkeleton />}>
        <TwoStep searchParams={searchParams} />
      </Suspense>
    </AuthFrame>
  );
}
