import type { Metadata } from "next";
import { Suspense } from "react";
import { safeNextPath } from "@/lib/auth-paths";
import { AuthFrame } from "@/ui/auth-frame";
import Link from "next/link";
import { joinHref } from "../../(site)/join-link";
import { GoogleForm } from "../google-form";
import { newAccounts, signInErrors, signInWords } from "../words";

// The address can carry ?next=/invite/{token}, so keep it from other sites and search engines.
// Not "no-referrer": see GoogleForm.
export const metadata: Metadata = {
  title: "Sign in · Dealer",
  referrer: "same-origin",
  robots: { index: false, follow: false },
};

async function SignInForm({
  searchParams,
}: {
  searchParams: PageProps<"/sign-in">["searchParams"];
}) {
  const params = await searchParams;
  const next = safeNextPath(typeof params.next === "string" ? params.next : undefined);
  const error = typeof params.error === "string" ? signInErrors[params.error] : undefined;
  return <GoogleForm next={next} label="Sign in with Google" error={error} />;
}

/** The website's "Request access" email, while new accounts are closed and there is an address. */
function RequestAccess() {
  const href = joinHref();
  if (newAccounts === "open" || !href.startsWith("mailto:")) return null;
  return (
    <>
      {" "}
      <a href={href} className="text-brand-600 underline underline-offset-2">
        Request access
      </a>
    </>
  );
}

export default function SignInPage(props: PageProps<"/sign-in">) {
  return (
    <AuthFrame>
      <h1>Sign in to DEALER</h1>
      <p className="text-text-secondary">
        {signInWords[newAccounts].account}
        <RequestAccess />
      </p>
      <div className="mt-8 flex flex-col gap-4">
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
      </div>
    </AuthFrame>
  );
}
