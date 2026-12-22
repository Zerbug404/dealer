"use client";

import { useState, useTransition } from "react";
import { saveOrderEmailAction } from "@/modules/orders/notification-actions";
import { Switch } from "@/ui/switch";
import { useToast } from "@/ui/toast";

/** The new-order email, saved as soon as it is switched. Owners. */
export function NotificationsForm({ slug, initial }: { slug: string; initial: boolean }) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  function change(next: boolean) {
    if (pending) return;
    setOn(next);
    setError(undefined);
    startTransition(async () => {
      const result = await saveOrderEmailAction(slug, next).catch(() => null);
      if (result?.ok) {
        toast({ tone: "success", title: next ? "New-order emails on" : "New-order emails off" });
        return;
      }
      setOn(!next);
      setError(result?.error ?? "The setting was not saved. Check your connection and try again.");
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <Switch
        label="Email new orders"
        description="Everyone in your team gets an email with the order number, customer, total and a link."
        checked={on}
        busy={pending}
        onCheckedChange={change}
      />
      {error ? (
        <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
