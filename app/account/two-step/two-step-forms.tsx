"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import {
  enterCodeAction,
  finishTwoStepAction,
  startTwoStepAction,
  type TwoStepResult,
  type TwoStepSetup,
} from "@/modules/accounts/two-step-actions";
import { Button } from "@/ui/button";
import { Field } from "@/ui/field";
import { Input } from "@/ui/input";

const offline = "Could not reach DEALER. Check your connection and try again.";

function CodeEntry({
  next,
  button,
  check,
}: {
  next: string;
  button: string;
  check: (code: string) => Promise<TwoStepResult>;
}) {
  const [error, setError] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const [pending, startTransition] = useTransition();
  const busy = pending || leaving;

  // Focus on the code reads the error out and lets the person type over it.
  function fail(message: string) {
    setError(message);
    requestAnimationFrame(() => {
      const input = document.getElementById("code") as HTMLInputElement | null;
      input?.focus();
      input?.select();
    });
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        const code = String(new FormData(event.currentTarget).get("code") ?? "");
        setError(undefined);
        startTransition(async () => {
          try {
            const result = await check(code);
            if (!result.ok) return fail(result.error);
            // A full load, so every page reads the new session. Replacing this page keeps
            // the setup key out of the Back button's reach.
            setLeaving(true);
            window.location.replace(next);
          } catch {
            fail(offline);
          }
        });
      }}
    >
      <Field id="code" label="6-digit code" error={error}>
        <Input
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={20}
          required
          className="font-mono tabular-nums"
        />
      </Field>
      <Button type="submit" disabled={busy}>
        {busy ? "Checking" : button}
      </Button>
    </form>
  );
}

/** The code for this session, for someone who has set up their app. */
export function CodeForm({ next }: { next: string }) {
  return <CodeEntry next={next} button="Continue" check={enterCodeAction} />;
}

/** Shows a new key as a QR code, then takes the first code from the app. */
export function SetUpAuthenticator({ next }: { next: string }) {
  const [setup, setSetup] = useState<Extract<TwoStepSetup, { ok: true }>>();
  const [error, setError] = useState<string>();
  const [copy, setCopy] = useState<"copied" | "failed">();
  const [busy, startTransition] = useTransition();
  const firstStep = useRef<HTMLParagraphElement>(null);

  // The button that was pressed is gone, so move on to the first step.
  useEffect(() => {
    if (setup) firstStep.current?.focus();
  }, [setup]);

  if (!setup) {
    return (
      <div className="flex flex-col gap-3">
        <Button
          disabled={busy}
          onClick={() => {
            setError(undefined);
            startTransition(async () => {
              try {
                const result = await startTwoStepAction();
                if (result.ok) setSetup(result);
                else setError(result.error);
              } catch {
                setError(offline);
              }
            });
          }}
        >
          {busy ? "Preparing" : "Set up authenticator app"}
        </Button>
        {error ? (
          <p role="alert" className="text-small text-danger">
            {error}
          </p>
        ) : null}
      </div>
    );
  }
  return (
    <>
      <ol className="flex list-decimal flex-col gap-4 pl-5 text-body text-text">
        <li>
          <p ref={firstStep} tabIndex={-1} className="outline-none">
            Scan this code in your authenticator app.
          </p>
          {/* eslint-disable-next-line @next/next/no-img-element -- an inline SVG made for this one setup */}
          <img
            src={setup.qrCode}
            alt="QR code for your authenticator app"
            className="mt-3 size-48 rounded-md border border-border bg-surface p-2"
          />
          <p className="mt-3 text-small text-text-secondary">
            Can&apos;t scan it? Enter this key in the app:
          </p>
          <p className="font-mono text-small break-all text-text">{setup.key}</p>
          <div className="mt-2 flex items-center gap-3">
            <Button
              variant="secondary"
              onClick={() =>
                navigator.clipboard.writeText(setup.key).then(
                  () => setCopy("copied"),
                  () => setCopy("failed"),
                )
              }
            >
              Copy key
            </Button>
            <p role="status" className="text-small text-text-secondary">
              {copy === "copied" ? "Copied" : null}
              {copy === "failed" ? "Select the key and copy it yourself." : null}
            </p>
          </div>
        </li>
        <li>Enter the 6 digits the app shows.</li>
      </ol>
      <CodeEntry
        next={next}
        button="Turn on two-step sign-in"
        check={(code) => finishTwoStepAction(setup.factorId, code)}
      />
    </>
  );
}
