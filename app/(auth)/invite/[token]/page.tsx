import type { Metadata } from "next";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { previewInvitation, type InvitationStatus } from "@/modules/accounts/team";
import { AuthFrame } from "@/ui/auth-frame";
import { Skeleton } from "@/ui/skeleton";
import { GoogleForm } from "../../google-form";
import { newAccounts, signInWords } from "../../words";
import { AcceptForm } from "./accept-form";

// The token is in the address, so do not send it to other sites or let search engines keep it.
// Not "no-referrer": see GoogleForm.
export const metadata: Metadata = {
  title: "Join a business · Dealer",
  referrer: "same-origin",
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
      <>
        <h1>{message.title}</h1>
        <p className="text-text-secondary">{message.text}</p>
      </>
    );
  }

  const role = preview.role === "owner" ? "an owner" : "staff";
  return (
    <>
      <h1>Join {preview.businessName}</h1>
      <p className="mb-8 text-text-secondary">
        You have been invited to join {preview.businessName} on DEALER as {role}.
      </p>
      {user ? (
        <AcceptForm token={token} businessName={preview.businessName} />
      ) : (
        <div className="flex flex-col gap-3">
          <GoogleForm next={`/invite/${token}`} label="Sign in with Google to join" />
          <p className="text-small text-text-secondary">{signInWords[newAccounts].invite}</p>
        </div>
      )}
    </>
  );
}

export default function InvitePage(props: PageProps<"/invite/[token]">) {
  return (
    <AuthFrame>
      <Suspense
        fallback={
          <div className="flex flex-col gap-4" aria-busy="true">
            <Skeleton className="h-14 w-64" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-touch w-full rounded-md" />
          </div>
        }
      >
        <Invite params={props.params} />
      </Suspense>
    </AuthFrame>
  );
}
