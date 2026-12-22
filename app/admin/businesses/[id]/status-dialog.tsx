"use client";

import { useId, useState, useTransition } from "react";
import { setBusinessStatusAction } from "@/modules/admin/actions";
import { maxReasonLength, type BusinessStatus } from "@/modules/admin/rules";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Textarea } from "@/ui/input";
import { useToast } from "@/ui/toast";

const copy = {
  suspend: {
    action: "Suspend business",
    busy: "Suspending",
    done: "Business suspended",
    description:
      "Its store and workspace close at once. Nothing is deleted, and buyers can still open their order links.",
    hint: "Kept in the audit log. The business does not see it.",
  },
  restore: {
    action: "Restore business",
    busy: "Restoring",
    done: "Business restored",
    description: "Its store and workspace open again with everything as it was.",
    hint: "Kept in the audit log. The business does not see it.",
  },
};

/** Suspends an active business or restores a suspended one, after asking for a reason. */
export function StatusDialog({
  businessId,
  name,
  status,
}: {
  businessId: string;
  name: string;
  status: BusinessStatus;
}) {
  const suspending = status === "active";
  const text = suspending ? copy.suspend : copy.restore;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [busy, startTransition] = useTransition();
  const formId = useId();
  const toast = useToast();

  function fail(message: string) {
    setError(message);
    requestAnimationFrame(() => document.getElementById(`${formId}-reason`)?.focus());
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const reason = String(new FormData(event.currentTarget).get("reason") ?? "");
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await setBusinessStatusAction({
          businessId,
          status: suspending ? "suspended" : "active",
          reason,
        });
        if (!result.ok) return fail(result.error);
        setOpen(false);
        toast({
          tone: "success",
          title: result.changed
            ? text.done
            : `Someone else already ${suspending ? "suspended" : "restored"} it`,
        });
      } catch {
        fail("Nothing was changed. Check your connection and try again.");
      }
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setError(undefined);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary">{text.action}</Button>
      </DialogTrigger>
      <DialogContent
        title={`${suspending ? "Suspend" : "Restore"} ${name}?`}
        description={text.description}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              type="submit"
              form={formId}
              variant={suspending ? "danger" : "primary"}
              disabled={busy}
            >
              {busy ? text.busy : text.action}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate>
          <Field id={`${formId}-reason`} label="Reason" hint={text.hint} error={error}>
            <Textarea name="reason" rows={3} maxLength={maxReasonLength} required />
          </Field>
        </form>
      </DialogContent>
    </Dialog>
  );
}
