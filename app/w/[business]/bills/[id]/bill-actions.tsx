"use client";

import { Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { shareOrderAction } from "@/modules/orders/panel-actions";
import { Button } from "@/ui/button";
import { useToast } from "@/ui/toast";
import { WhatsAppMark } from "@/ui/whatsapp-mark";

/** Print, and send the bill to the buyer on WhatsApp while its order can be shared. */
export function BillActions({
  slug,
  orderId,
  canShare,
}: {
  slug: string;
  orderId: string;
  canShare: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  const share = () => {
    if (pending) return;
    // Opened during the tap so the browser allows it; pointed at WhatsApp once ready.
    const whatsapp = window.open("", "_blank");
    if (whatsapp) whatsapp.opener = null;
    startTransition(async () => {
      const result = await shareOrderAction(slug, orderId).catch(() => null);
      if (!result?.ok) {
        whatsapp?.close();
        toast({ tone: "error", title: result?.error ?? "WhatsApp could not open. Try again." });
        router.refresh();
        return;
      }
      if (whatsapp) whatsapp.location.href = result.url;
      else window.location.href = result.url;
    });
  };

  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row">
      <Button variant="secondary" onClick={() => window.print()}>
        <Printer aria-hidden className="size-4" strokeWidth={1.5} />
        Print
      </Button>
      {canShare ? (
        <Button
          aria-disabled={pending || undefined}
          aria-busy={pending || undefined}
          onClick={share}
        >
          <WhatsAppMark />
          {pending ? "Opening WhatsApp" : "Send on WhatsApp"}
        </Button>
      ) : null}
    </div>
  );
}
