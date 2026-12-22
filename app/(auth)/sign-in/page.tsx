import type { Metadata } from "next";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/auth-paths";
import { signInWithGoogle } from "@/modules/accounts/auth-actions";
import { Button } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { GoogleMark } from "@/ui/google-mark";
import { Logo } from "@/ui/logo";
import Link from "next/link";

// The address can carry ?next=/invite/{token}, so keep it out of referrers and search engines.
export const metadata: Metadata = {
  title: "Sign in · DEALER",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const errors: Record<string, string> = {
  failed: "Sign-in did not finish. Try again.",
  unavailable: "Google sign-in is not available right now. Try again in a minute.",
};

async function SignInForm({
  searchParams,
}: {
  searchParams: PageProps<"/sign-in">["searchParams"];
}) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : undefined);
  const error = typeof params.error === "string" ? errors[params.error] : undefined;
  return (
    <form action={signInWithGoogle} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      {error ? (
        <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
          {error}
        </p>
      ) : null}
      <Button type="submit" size="lg" className="w-full">
        <GoogleMark />
        Sign in with Google
      </Button>
    </form>
  );
}

export default function SignInPage(props: PageProps<"/sign-in">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardBody className="flex flex-col gap-6">
          <Logo className="self-start text-brand-900" />
          <div className="flex flex-col gap-1">
            <h1 className="text-title-sm font-semibold">Sign in to DEALER</h1>
            <p className="text-body text-text-secondary">
              Use your Google account. New here? Signing in creates your account.
            </p>
          </div>
          <Suspense fallback={<div className="h-touch rounded-md bg-muted" />}>
            <SignInForm searchParams={props.searchParams} />
          </Suspense>
          <p className="text-small text-text-secondary">
            By signing in you agree to the{" "}
            <Link href="/terms" className="text-brand-600 underline underline-offset-2">
              terms
            </Link>{" "}
            and the{" "}
            <Link href="/privacy" className="text-brand-600 underline underline-offset-2">
              privacy policy
            </Link>
            .
          </p>
        </CardBody>
      </Card>
    </main>
  );
}
