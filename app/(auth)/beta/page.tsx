import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { contactEmail, publicOrigin } from "@/lib/site";
import { getBetaPage } from "@/modules/admin/beta-queries";
import { AuthFrame } from "@/ui/auth-frame";
import { buttonClasses } from "@/ui/button";
import { Skeleton } from "@/ui/skeleton";
import { join, site } from "../../(site)/content";
import { whatsappHref } from "../../(site)/join-link";
import { AskOnWhatsApp } from "./ask-on-whatsapp";
import { BetaForm } from "./beta-form";

// Registering for the beta (decision 0044). It only saves the details: no account is made.

export const metadata: Metadata = {
  metadataBase: new URL(publicOrigin),
  title: `${join.pilot.label} · Dealer`,
  description:
    "DEALER is in a free, invite-only beta for importers, wholesalers and distributors. See whether registration is open.",
  alternates: { canonical: join.pilot.href },
};

async function Registration() {
  await connection();
  const { isOpen, ...text } = await getBetaPage();
  if (isOpen) {
    return (
      <BetaForm
        text={text}
        whatsapp={whatsappHref()}
        email={contactEmail()}
        siteKey={process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? null}
      />
    );
  }
  return (
    <>
      <h1>Beta registration is closed</h1>
      <p className="mb-8 text-text-secondary">
        We are not taking new registrations right now. If you registered before, we still have your
        details.
      </p>
      <div className="flex flex-wrap gap-3">
        <Link href="/" className={buttonClasses({ variant: "secondary", size: "lg" })}>
          Back to the website
        </Link>
        <AskOnWhatsApp href={whatsappHref()} />
      </div>
    </>
  );
}

function FormSkeleton() {
  return (
    <div className="flex flex-col gap-5" role="status" aria-busy="true" aria-label="Loading">
      <Skeleton className="h-12 w-72 max-w-full" />
      <Skeleton className="mb-3 h-5 w-full" />
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="flex flex-col gap-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-touch w-full sm:h-10" />
        </div>
      ))}
      <Skeleton className="h-touch w-full" />
    </div>
  );
}

export default function BetaPage() {
  // Once anyone may join, old links to this page lead to the normal way in.
  if (site.access !== "pilot") redirect(join.open.href);
  return (
    <AuthFrame>
      <Suspense fallback={<FormSkeleton />}>
        <Registration />
      </Suspense>
    </AuthFrame>
  );
}
