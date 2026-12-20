import type { Metadata } from "next";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/auth-paths";
import { signInWithGoogle } from "@/modules/accounts/auth-actions";
import { Button } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";

export const metadata: Metadata = { title: "Sign in · DEALER" };

const errors: Record<string, string> = {
  failed: "Sign-in did not finish. Try again.",
  unavailable: "Google sign-in is not available right now. Try again in a minute.",
};

function GoogleMark() {
  // Google's "G" mark, drawn with currentColor so it follows the button text colour.
  return (
    <svg aria-hidden viewBox="0 0 24 24" fill="currentColor">
      <path d="M21.35 11.1H12v2.98h5.38c-.24 1.4-1.66 4.1-5.38 4.1-3.24 0-5.88-2.68-5.88-5.98S8.76 6.22 12 6.22c1.84 0 3.08.78 3.78 1.46l2.58-2.48C16.74 3.68 14.6 2.7 12 2.7 6.92 2.7 2.8 6.82 2.8 12s4.12 9.3 9.2 9.3c5.3 0 8.82-3.72 8.82-8.98 0-.6-.06-1.06-.14-1.52Z" />
    </svg>
  );
}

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
          <div className="flex flex-col gap-1">
            <h1 className="text-title-sm font-semibold">Sign in to DEALER</h1>
            <p className="text-body text-text-secondary">
              Use your Google account. New here? Signing in creates your account.
            </p>
          </div>
          <Suspense fallback={<div className="h-touch rounded-md bg-muted" />}>
            <SignInForm searchParams={props.searchParams} />
          </Suspense>
        </CardBody>
      </Card>
    </main>
  );
}
