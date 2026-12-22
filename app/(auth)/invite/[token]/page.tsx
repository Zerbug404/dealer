import type { Metadata } from "next";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { signInWithGoogle } from "@/modules/accounts/auth-actions";
import { previewInvitation, type InvitationStatus } from "@/modules/accounts/team";
import { Button } from "@/ui/button";
import { Card, CardBody } from "@/ui/card";
import { GoogleMark } from "@/ui/google-mark";
import { Logo } from "@/ui/logo";
import { Skeleton } from "@/ui/skeleton";
import { AcceptForm } from "./accept-form";

// The token is in the address, so do not send it to other sites or let search engines keep it.
export const metadata: Metadata = {
  title: "Join a business · DEALER",
  referrer: "no-referrer",
  robots: { index: false, follow: false },
};

const unusable: Record<Exclude<InvitationStatus, "valid">, { title: string; text: string }> = {
  used: {
    title: "This link has been used",
    text: "Each invite link works once. Ask the owner for a new one.",
  },
  expired: { title: "This link has expired", text: "Ask the owner for a new invite link." },
  revoked: { title: "This link was cancelled", text: "Ask the owner for a new invite link." },
  unavailable: {
    title: "This business is not available",
    text: "It cannot take new members right now.",
  },
  invalid: {
    title: "This link is not valid",
    text: "Check that you opened the whole link, or ask the owner for a new one.",
  },
};

async function Invite({ params }: { params: PageProps<"/invite/[token]">["params"] }) {
  const { token } = await params;
  const [preview, user] = await Promise.all([previewInvitation(token), getCurrentUser()]);

  if (preview.status !== "valid") {
    const message = unusable[preview.status];
    return (
      <div className="flex flex-col gap-1">
        <h1 className="text-title-sm font-semibold text-text">{message.title}</h1>
        <p className="text-body text-text-secondary">{message.text}</p>
      </div>
    );
  }

  const role = preview.role === "owner" ? "an owner" : "staff";
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-title-sm font-semibold text-text">Join {preview.businessName}</h1>
        <p className="text-body text-text-secondary">
          You have been invited to join {preview.businessName} on DEALER as {role}.
        </p>
      </div>
      {user ? (
        <AcceptForm token={token} businessName={preview.businessName} />
      ) : (
        <form action={signInWithGoogle} className="flex flex-col gap-3">
          <input type="hidden" name="next" value={`/invite/${token}`} />
          <Button type="submit" size="lg" className="w-full">
            <GoogleMark />
            Sign in with Google to join
          </Button>
          <p className="text-small text-text-secondary">
            New to DEALER? Signing in creates your account.
          </p>
        </form>
      )}
    </div>
  );
}

export default function InvitePage(props: PageProps<"/invite/[token]">) {
  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16">
      <Card className="w-full max-w-sm">
        <CardBody className="flex flex-col gap-6">
          <Logo className="self-start text-brand-900" />
          <Suspense
            fallback={
              <div className="flex flex-col gap-4" aria-busy="true">
                <Skeleton className="h-7 w-48" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-touch w-full rounded-md" />
              </div>
            }
          >
            <Invite params={props.params} />
          </Suspense>
        </CardBody>
      </Card>
    </main>
  );
}
