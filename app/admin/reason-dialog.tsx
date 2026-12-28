"use client";

import Link from "next/link";
import { useId, useState, useTransition } from "react";
import type { AdminChangeResult } from "@/modules/admin/actions";
import { maxReasonLength } from "@/modules/admin/rules";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Textarea } from "@/ui/input";
import { useToast } from "@/ui/toast";

/** A button that asks before an admin changes a business, with one text field. */
export function ReasonDialog({
  businessId,
  title,
  description,
  action,
  busyLabel,
  trigger = "secondary",
  danger,
  field,
  done,
  unchanged,
  onConfirm,
}: {
  businessId: string;
  title: string;
  description: string;
  /** The words on the button that opens the dialog and the one that confirms. */
  action: string;
  busyLabel: string;
  trigger?: "primary" | "secondary";
  danger?: boolean;
  /** Left out when there is nothing to write. */
  field?: { label: string; hint: string };
  done: string;
  /** Shown when somebody else was first. */
  unchanged: string;
  onConfirm: (text: string) => Promise<AdminChangeResult>;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const formId = useId();
  const toast = useToast();

  function fail(message: string) {
    setError(message);
    if (field) {
      requestAnimationFrame(() => document.getElementById(`${formId}-reason`)?.focus());
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = String(new FormData(event.currentTarget).get("reason") ?? "");
    setError(undefined);
    setNeedsCode(false);
    startTransition(async () => {
      try {
        const result = await onConfirm(text);
        if (!result.ok) {
          setNeedsCode(result.needsCode === true);
          return fail(result.error);
        }
        setOpen(false);
        toast({ tone: "success", title: result.changed ? done : unchanged });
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
        setNeedsCode(false);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant={trigger}>{action}</Button>
      </DialogTrigger>
      <DialogContent
        title={title}
        description={description}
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
              variant={danger ? "danger" : "primary"}
              disabled={busy}
            >
              {busy ? busyLabel : action}
            </Button>
          </>
        }
      >
        <form id={formId} onSubmit={submit} noValidate>
          {field ? (
            <Field id={`${formId}-reason`} label={field.label} hint={field.hint} error={error}>
              <Textarea name="reason" rows={3} maxLength={maxReasonLength} required />
            </Field>
          ) : (
            <p role="alert" className="text-small text-danger empty:sr-only">
              {error}
            </p>
          )}
          {needsCode ? (
            <Link
              href={`/account/two-step?next=/admin/businesses/${businessId}`}
              className="mt-2 inline-flex min-h-touch items-center text-body text-accent underline underline-offset-4"
            >
              Enter code
            </Link>
          ) : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
