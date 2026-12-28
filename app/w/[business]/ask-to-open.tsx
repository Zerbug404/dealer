"use client";

import { useState, useTransition } from "react";
import { requestStoreOpeningAction } from "@/modules/accounts/store-opening-actions";
import { Button } from "@/ui/button";
import { useToast } from "@/ui/toast";

/** Asks DEALER to open the store. The page shows "Waiting" once it is sent. */
export function AskToOpen({ slug }: { slug: string }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();
  const toast = useToast();
  return (
    <div className="flex flex-col gap-2">
      <Button
        disabled={busy}
        onClick={() => {
          setError(null);
          startTransition(async () => {
            const result = await requestStoreOpeningAction(slug).catch(() => ({
              ok: false as const,
              error: "Your request was not sent. Check your connection and try again.",
            }));
            if (!result.ok) return setError(result.error);
            toast({ tone: "success", title: "Request sent" });
            // This button goes away, so the focus moves to the card that says what happens now.
            document.getElementById("store-opening")?.focus();
          });
        }}
      >
        {busy ? "Sending" : "Ask to open"}
      </Button>
      <p role="alert" className="text-small text-danger empty:sr-only">
        {error}
      </p>
    </div>
  );
}
