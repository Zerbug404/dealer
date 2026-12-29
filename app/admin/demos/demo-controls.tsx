"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import {
  clearDemosAction,
  giveDemoAccessAction,
  sendDemoInvitationAction,
  setDemoAction,
  type AdminChangeResult,
} from "@/modules/admin/actions";
import type { DemoTemplate } from "@/modules/admin/queries";
import type { InvitationOutcome } from "@/modules/demo/invitation-email";
import { accessDays, defaultAccessDays } from "@/modules/demo/rules";
import { Button } from "@/ui/button";
import { Checkbox } from "@/ui/checkbox";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";
import { Select } from "@/ui/select";
import { Switch } from "@/ui/switch";
import { useToast } from "@/ui/toast";

const offline = {
  ok: false as const,
  error: "Nothing was changed. Check your connection and try again.",
  needsCode: undefined,
};

/** What the admin reads about an email. "Sent" means the email service took it. */
const invitationWords: Record<InvitationOutcome, { tone: "success" | "error"; text: string }> = {
  sent: { tone: "success", text: "Invitation email sent" },
  recent: { tone: "error", text: "Not emailed again: it was tried in the last 10 minutes" },
  limit: { tone: "error", text: "Not emailed: today's email limit is used up" },
  failed: { tone: "error", text: "Not emailed: the email service did not take it" },
};

function EnterCode() {
  return (
    <Link
      href="/account/two-step?next=/admin/demos"
      className="inline-flex min-h-touch items-center self-start text-body text-accent underline underline-offset-4"
    >
      Enter code
    </Link>
  );
}

/** `canEmail`: this deployment can send email, so the choice is real. */
export function GiveAccessForm({ canEmail }: { canEmail: boolean }) {
  const [error, setError] = useState<string>();
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setError(undefined);
    setNeedsCode(false);
    startTransition(async () => {
      const result = await giveDemoAccessAction({
        email: String(data.get("email") ?? ""),
        days: String(data.get("days") ?? ""),
        invite: data.get("invite") === "on",
      }).catch(() => offline);
      if (result.ok) {
        form.reset();
        const emailed = result.invitation && invitationWords[result.invitation];
        toast({
          tone: emailed?.tone ?? "success",
          title: result.changed
            ? `New end date saved for ${result.email}`
            : `${result.email} can use the demos`,
          description: emailed?.text,
        });
        return;
      }
      setNeedsCode(result.needsCode === true);
      setError(result.error);
      input.current?.focus();
    });
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row">
        <Field
          id="demo-email"
          label="Google email"
          hint="For someone who has access already, this moves the end date."
          error={error}
          className="sm:w-full sm:max-w-md"
        >
          <Input
            ref={input}
            name="email"
            type="email"
            autoComplete="off"
            maxLength={254}
            required
          />
        </Field>
        <Field id="demo-days" label="Access for">
          <Select name="days" defaultValue={defaultAccessDays}>
            {accessDays.map((days) => (
              <option key={days} value={days}>
                {days} days
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {canEmail ? (
        <Checkbox
          id="demo-invite"
          name="invite"
          defaultChecked
          label="Email them an invitation"
          description="With a link to the demos, the end date and how to sign in. Someone new to DEALER can sign in only while new sign-ups are open."
        />
      ) : null}
      {needsCode ? <EnterCode /> : null}
      <Button type="submit" disabled={busy} className="sm:self-start">
        {busy ? "Giving access" : "Give access"}
      </Button>
    </form>
  );
}

/** On or off for new copies, and whether the example storefront is public. */
export function DemoSwitches({ demo }: { demo: DemoTemplate }) {
  const [shown, setShown] = useState({ available: demo.available, isPublic: demo.isPublic });
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const toast = useToast();

  function save(next: typeof shown) {
    const before = shown;
    setShown(next);
    setNeedsCode(false);
    startTransition(async () => {
      const result: AdminChangeResult = await setDemoAction({ demoId: demo.id, ...next }).catch(
        () => offline,
      );
      if (result.ok) return;
      setShown(before);
      setNeedsCode(result.needsCode === true);
      toast({ tone: "error", title: result.error });
    });
  }

  return (
    <div className="flex flex-wrap gap-x-6">
      <Switch
        label="On offer"
        checked={shown.available}
        busy={busy}
        disabled={busy}
        onCheckedChange={(available) => save({ ...shown, available })}
      />
      <Switch
        label="Public store"
        checked={shown.isPublic}
        busy={busy}
        disabled={busy}
        onCheckedChange={(isPublic) => save({ ...shown, isPublic })}
      />
      {needsCode ? <EnterCode /> : null}
    </div>
  );
}

/** Emails the invitation again. */
export function SendInvitation({ id, email }: { id: string; email: string }) {
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const toast = useToast();

  function send() {
    setNeedsCode(false);
    startTransition(async () => {
      const result = await sendDemoInvitationAction({ accessId: id }).catch(() => ({
        ok: false as const,
        error: "No answer. Reload the page before you try again.",
        needsCode: undefined,
      }));
      if (!result.ok) {
        setNeedsCode(result.needsCode === true);
        toast({ tone: "error", title: result.error });
        return;
      }
      const { tone, text } = invitationWords[result.invitation];
      toast({ tone, title: text, description: email });
    });
  }

  return (
    <>
      {needsCode ? <EnterCode /> : null}
      <Button variant="ghost" className="max-sm:min-h-touch" disabled={busy} onClick={send}>
        {busy ? "Sending" : "Send invitation"}
        <span className="sr-only"> to {email}</span>
      </Button>
    </>
  );
}

/** Deletes the person's copies, or ends their access as well. Asks first. */
export function ClearDemos({ id, email, end }: { id: string; email: string; end: boolean }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const toast = useToast();
  const label = end ? "End access" : "Reset copies";

  function confirm() {
    setError(undefined);
    setNeedsCode(false);
    startTransition(async () => {
      const result = await clearDemosAction({ accessId: id, end }).catch(() => offline);
      if (!result.ok) {
        setNeedsCode(result.needsCode === true);
        setError(result.error);
        return;
      }
      setOpen(false);
      toast({
        tone: "success",
        title: !result.changed
          ? "This access had already ended"
          : end
            ? "Access ended"
            : "Copies deleted",
      });
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setError(undefined);
        setNeedsCode(false);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" className="max-sm:min-h-touch">
          {label}
          <span className="sr-only"> of {email}</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        title={end ? "End demo access?" : "Reset demo copies?"}
        description={
          end
            ? `${email} can no longer open the demos, and their copies are deleted. Their account and any real business stay.`
            : `The copies of ${email} are deleted with everything they tried. They can open fresh ones.`
        }
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button variant="danger" disabled={busy} onClick={confirm}>
              {busy ? "Saving" : label}
            </Button>
          </>
        }
      >
        {error ? (
          <div className="flex flex-col gap-2">
            <p role="alert" className="text-body text-danger">
              {error}
            </p>
            {needsCode ? <EnterCode /> : null}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
