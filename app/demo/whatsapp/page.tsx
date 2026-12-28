import type { Metadata } from "next";
import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { demoAccessUntil } from "@/modules/demo/queries";
import { StatusPage } from "@/ui/status-page";
import { Skeleton } from "@/ui/skeleton";
import { CloseTab } from "./close-tab";

// Where WhatsApp would open. Demo businesses link here instead, so nothing is ever sent.

export const metadata: Metadata = {
  title: "WhatsApp in a demo · DEALER",
  robots: { index: false, follow: false },
};

async function Message({ searchParams }: Pick<PageProps<"/demo/whatsapp">, "searchParams">) {
  const [{ text }, user] = await Promise.all([searchParams, getCurrentUser()]);
  // Shown only to someone with demo access: a link must not put anyone's words on this page.
  const invited = user !== null && (await demoAccessUntil(user.id)) !== null;
  const message = invited && typeof text === "string" ? text.slice(0, 4000) : "";
  return (
    <StatusPage
      title="WhatsApp opens here"
      description={
        message
          ? "In a real store this message would be ready to send in WhatsApp. In a demo nothing is sent."
          : "In a real store the chat would open in WhatsApp. In a demo nothing is sent."
      }
    >
      <div className="flex w-full flex-col gap-4">
        {message ? (
          <p className="max-h-96 overflow-y-auto rounded-md bg-muted p-4 text-body break-words whitespace-pre-line text-text">
            {message}
          </p>
        ) : null}
        {invited ? (
          <CloseTab />
        ) : (
          <p className="text-body text-text-secondary">You can close this tab.</p>
        )}
      </div>
    </StatusPage>
  );
}

export default function DemoWhatsAppPage({ searchParams }: PageProps<"/demo/whatsapp">) {
  return (
    <Suspense fallback={<Skeleton className="m-auto h-48 w-full max-w-sm rounded-lg" />}>
      <Message searchParams={searchParams} />
    </Suspense>
  );
}
