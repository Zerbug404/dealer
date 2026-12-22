"use client";

import { useState, useTransition } from "react";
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
  const [busy, startTransition] = useTransition();
  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        const code = String(new FormData(event.currentTarget).get("code") ?? "");
        startTransition(async () => {
          try {
            const result = await check(code);
            // A full load, so every page reads the new session.
            if (result.ok) window.location.assign(next);
            else setError(result.error);
          } catch {
            setError(offline);
          }
        });
      }}
    >
      <Field id="code" label="6-digit code" error={error} live>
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
  const [busy, startTransition] = useTransition();

  if (!setup) {
    return (
      <div className="flex flex-col gap-3">
        <Button
          disabled={busy}
          onClick={() =>
            startTransition(async () => {
              try {
                const result = await startTwoStepAction();
                if (result.ok) setSetup(result);
                else setError(result.error);
              } catch {
                setError(offline);
              }
            })
          }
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
          Scan this code in your authenticator app.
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
