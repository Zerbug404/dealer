"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { inviteSellerAction, withdrawInvitationAction } from "@/modules/admin/actions";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { useToast } from "@/ui/toast";

const offline = "Nothing was changed. Check your connection and try again.";

function EnterCode() {
  return (
    <Link
      href="/account/two-step?next=/admin/invitations"
      className="inline-flex min-h-touch items-center self-start text-body text-accent underline underline-offset-4"
    >
      Enter code
    </Link>
  );
}

export function InviteSellerForm() {
  const [error, setError] = useState<string>();
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const email = String(new FormData(form).get("email") ?? "");
    setError(undefined);
    setNeedsCode(false);
    startTransition(async () => {
      const result = await inviteSellerAction({ email }).catch(() => ({
        ok: false as const,
        error: offline,
        needsCode: undefined,
      }));
      if (result.ok) {
        form.reset();
        toast({ tone: "success", title: `${result.email} is invited` });
        return;
      }
      setNeedsCode(result.needsCode === true);
      setError(result.error);
      input.current?.focus();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field
        id="invite-email"
        label="Google email"
        hint="The Google account they will sign in with. It can set up one store."
        error={error}
        className="sm:max-w-md"
      >
        <Input ref={input} name="email" type="email" autoComplete="off" maxLength={254} required />
      </Field>
      {needsCode ? <EnterCode /> : null}
      <Button type="submit" disabled={busy} className="sm:self-start">
        {busy ? "Inviting" : "Invite seller"}
      </Button>
    </form>
  );
}

/** Withdraws at once: the same email can be invited again. */
export function WithdrawInvitation({ id, email }: { id: string; email: string }) {
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const toast = useToast();
  if (needsCode) return <EnterCode />;
  return (
    <Button
      variant="ghost"
      disabled={busy}
      aria-label={`Withdraw the invitation for ${email}`}
      onClick={() =>
        startTransition(async () => {
          const result = await withdrawInvitationAction({ invitationId: id }).catch(() => ({
            ok: false as const,
            error: offline,
            needsCode: undefined,
          }));
          if (!result.ok) {
            setNeedsCode(result.needsCode === true);
            toast({ tone: "error", title: result.error });
          } else {
            toast({
              tone: "success",
              title: result.changed ? "Invitation withdrawn" : "This invitation was already used",
            });
          }
        })
      }
    >
      {busy ? "Withdrawing" : "Withdraw"}
    </Button>
  );
}
