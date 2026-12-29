"use client";

import { useOptimistic, useState, useTransition } from "react";
import {
  exportBetaRegistrationsAction,
  openBetaPageAction,
  removeBetaRegistrationAction,
  saveBetaTextAction,
  setBetaStatusAction,
} from "@/modules/admin/beta-actions";
import {
  betaPageDefaults,
  betaStatuses,
  betaStatusLabels,
  betaTextLimits,
  type BetaPageText,
  type BetaStatus,
} from "@/modules/admin/beta-rules";
import { Button } from "@/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/ui/dialog";
import { Field } from "@/ui/field";
import { Input, Textarea } from "@/ui/input";
import { Select } from "@/ui/select";
import { Switch } from "@/ui/switch";
import { useToast } from "@/ui/toast";
import { ExportButton } from "../../w/[business]/export-button";
import { EnterCode } from "../enter-code";

const offline = {
  ok: false as const,
  error: "Nothing was changed. Check your connection and try again.",
  needsCode: undefined,
};
const page = "/admin/registrations";

/** Where a person stands. Saved as soon as it is chosen. */
export function StatusSelect({
  id,
  person,
  status,
}: {
  id: string;
  person: string;
  status: BetaStatus;
}) {
  // Goes back by itself when saving fails, and follows a change made elsewhere.
  const [chosen, setChosen] = useOptimistic(status);
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const toast = useToast();

  function change(next: BetaStatus) {
    if (busy) return;
    setNeedsCode(false);
    startTransition(async () => {
      setChosen(next);
      const result = await setBetaStatusAction({ id, status: next }).catch(() => offline);
      if (result.ok) {
        toast({ tone: "success", title: `${person}: ${betaStatusLabels[next]}` });
        return;
      }
      setNeedsCode(result.needsCode === true);
      toast({ tone: "error", title: result.error });
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <Select
        aria-label={`Status of ${person}`}
        value={chosen}
        aria-busy={busy || undefined}
        onChange={(event) => change(event.target.value as BetaStatus)}
        className="w-36"
      >
        {betaStatuses.map((option) => (
          <option key={option} value={option}>
            {betaStatusLabels[option]}
          </option>
        ))}
      </Select>
      {needsCode ? <EnterCode next={page} /> : null}
    </div>
  );
}

/** Deletes a registration, after asking. */
export function RemoveRegistration({ id, person }: { id: string; person: string }) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<{ error: string; needsCode?: boolean }>();
  const [busy, startTransition] = useTransition();
  const toast = useToast();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setProblem(undefined);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" aria-label={`Delete the registration of ${person}`}>
          Delete
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Delete this registration?"
        description={`The details of ${person} are deleted for good. This can’t be undone.`}
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() =>
                startTransition(async () => {
                  const result = await removeBetaRegistrationAction({ id }).catch(() => offline);
                  if (!result.ok) return setProblem(result);
                  setOpen(false);
                  toast({ tone: "success", title: "Registration deleted" });
                })
              }
            >
              {busy ? "Deleting" : "Delete"}
            </Button>
          </>
        }
      >
        <p role="alert" className="text-small text-danger empty:sr-only">
          {problem?.error}
        </p>
        {problem?.needsCode ? <EnterCode next={page} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/** Downloads what the list shows, all pages of it. */
export function ExportRegistrations({ params }: { params: Record<string, string> }) {
  const [needsCode, setNeedsCode] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <ExportButton
        label="Export CSV"
        fileName="beta-registrations.csv"
        noun="registration"
        load={async () => {
          setNeedsCode(false);
          const result = await exportBetaRegistrationsAction(params);
          setNeedsCode(!result.ok && result.needsCode === true);
          return result;
        }}
      />
      {needsCode ? <EnterCode next={page} /> : null}
    </div>
  );
}

export function OpenSwitch({ initial }: { initial: boolean }) {
  const [on, setOn] = useOptimistic(initial);
  const [needsCode, setNeedsCode] = useState(false);
  const [busy, startTransition] = useTransition();
  const toast = useToast();

  function change(next: boolean) {
    if (busy) return;
    setNeedsCode(false);
    startTransition(async () => {
      setOn(next);
      const result = await openBetaPageAction(next).catch(() => offline);
      if (result.ok) {
        toast({ tone: "success", title: next ? "Registration is open" : "Registration is closed" });
        return;
      }
      setNeedsCode(result.needsCode === true);
      toast({ tone: "error", title: result.error });
    });
  }

  return (
    <div className="flex flex-col">
      <Switch
        label="Take new registrations"
        description="When this is off, the page says registration is closed. Everyone here stays."
        checked={on}
        busy={busy}
        onCheckedChange={change}
      />
      {needsCode ? <EnterCode next={page} /> : null}
    </div>
  );
}

const textFields = [
  ["heading", "Heading", Input],
  ["intro", "Line under the heading", Textarea],
  ["thanks", "Message after registering", Textarea],
] as const;

/** The words on the page. Empty ones go back to the standard words. */
export function EditText({ text }: { text: BetaPageText }) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<{ error: string; field?: string; needsCode?: boolean }>();
  const [busy, startTransition] = useTransition();
  const toast = useToast();

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const value = (name: string) => String(data.get(name) ?? "");
    setProblem(undefined);
    startTransition(async () => {
      const result = await saveBetaTextAction({
        heading: value("heading"),
        intro: value("intro"),
        thanks: value("thanks"),
      }).catch(() => offline);
      if (!result.ok) return setProblem(result);
      setOpen(false);
      toast({ tone: "success", title: "Text saved" });
    });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setProblem(undefined);
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="secondary">Edit text</Button>
      </DialogTrigger>
      <DialogContent
        title="Text on the registration page"
        description="Leave a box empty to use the standard text."
        footer={
          <>
            <DialogClose asChild>
              <Button variant="secondary" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" form="beta-text" disabled={busy}>
              {busy ? "Saving" : "Save text"}
            </Button>
          </>
        }
      >
        <form id="beta-text" onSubmit={submit} noValidate className="flex flex-col gap-4">
          {textFields.map(([name, label, Control]) => (
            <Field
              key={name}
              id={`beta-${name}`}
              label={label}
              error={problem?.field === name ? problem.error : undefined}
            >
              <Control
                name={name}
                defaultValue={text[name]}
                placeholder={betaPageDefaults[name]}
                maxLength={betaTextLimits[name]}
              />
            </Field>
          ))}
          <p role="alert" className="text-small text-danger empty:sr-only">
            {problem && !problem.field ? problem.error : null}
          </p>
          {problem?.needsCode ? <EnterCode next={page} /> : null}
        </form>
      </DialogContent>
    </Dialog>
  );
}
