"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveAskForPricingAction } from "@/modules/accounts/storefront-actions";
import { Card, CardBody } from "@/ui/card";
import { Switch } from "@/ui/switch";
import { useToast } from "@/ui/toast";

/** Whether the store invites buyers to ask for business pricing. Applies at once. */
export function PricingSwitch({ slug, on }: { slug: string; on: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [shown, setShown] = useState(on);
  const [saving, startTransition] = useTransition();
  const change = (next: boolean) => {
    if (saving) return;
    setShown(next);
    startTransition(async () => {
      const result = await saveAskForPricingAction(slug, next).catch(() => ({
        ok: false as const,
        error: "This was not saved. Try again.",
      }));
      if (!result.ok) {
        setShown(!next);
        toast({ tone: "error", title: result.error });
        return;
      }
      toast({
        tone: "success",
        title: next ? "Your store takes pricing requests" : "Pricing requests turned off",
      });
      router.refresh();
    });
  };
  return (
    <Card>
      <CardBody className="py-2 sm:py-2">
        <Switch
          label="Invite buyers to ask for business pricing"
          description="Shows Request pricing in your store. When it is off, businesses you approved keep their prices and requests you already have stay here."
          checked={shown}
          onCheckedChange={change}
          busy={saving}
        />
      </CardBody>
    </Card>
  );
}
