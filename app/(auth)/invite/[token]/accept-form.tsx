"use client";

import { useActionState } from "react";
import { acceptInviteAction, type AcceptState } from "@/modules/accounts/team-actions";
import { Button } from "@/ui/button";

export function AcceptForm({ token, businessName }: { token: string; businessName: string }) {
  const [state, formAction, joining] = useActionState<AcceptState>(
    acceptInviteAction.bind(null, token),
    {},
  );
  return (
    <form action={formAction} className="flex flex-col gap-3">
      <p
        role="alert"
        className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger empty:hidden"
      >
        {state.error}
      </p>
      <Button type="submit" size="lg" className="w-full" disabled={joining}>
        {joining ? "Joining..." : `Join ${businessName}`}
      </Button>
    </form>
  );
}
