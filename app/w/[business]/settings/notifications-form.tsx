"use client";

import { useState, useTransition } from "react";
import { saveOrderEmailAction } from "@/modules/orders/notification-actions";
import { saveTradeEmailAction } from "@/modules/pricing/trade-email-actions";
import { Switch } from "@/ui/switch";
import { useToast } from "@/ui/toast";

type Setting = {
  label: string;
  description: string;
  /** Starts the message after a change: "New-order emails on". */
  name: string;
  initial: boolean;
  save: (on: boolean) => Promise<{ ok: true } | { ok: false; error: string }>;
};

function EmailSwitch({ label, description, name, initial, save }: Setting) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const toast = useToast();

  function change(next: boolean) {
    if (pending) return;
    setOn(next);
    setError(undefined);
    startTransition(async () => {
      const result = await save(next).catch(() => null);
      if (result?.ok) {
        toast({ tone: "success", title: `${name} ${next ? "on" : "off"}` });
        return;
      }
      setOn(!next);
      setError(result?.error ?? "The setting was not saved. Check your connection and try again.");
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <Switch
        label={label}
        description={description}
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

/** The emails a business gets, each saved as soon as it is switched. Owners. */
export function NotificationsForm({
  slug,
  orderEmail,
  tradeEmail,
}: {
  slug: string;
  orderEmail: boolean;
  tradeEmail: boolean;
}) {
  return (
    <div className="flex flex-col gap-2">
      <EmailSwitch
        label="Email new orders"
        description="Everyone in your team gets an email with the order number, customer, total and a link."
        name="New-order emails"
        initial={orderEmail}
        save={(on) => saveOrderEmailAction(slug, on)}
      />
      <EmailSwitch
        label="Email trade requests"
        description="Owners get an email when a business asks for your trade prices."
        name="Trade request emails"
        initial={tradeEmail}
        save={(on) => saveTradeEmailAction(slug, on)}
      />
    </div>
  );
}
