"use client";

import { unstable_rethrow } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { signInWithGoogle } from "@/modules/accounts/auth-actions";
import { Button } from "@/ui/button";
import { GoogleMark } from "@/ui/google-mark";
import { connectionError } from "./words";

// Long enough for a slow connection to leave the page, short enough not to strand anyone
// whose browser never left it.
const giveUpAfter = 10_000;

/**
 * The button that starts Google sign-in. Until the page's scripts run, the browser sends the
 * form by itself, so a page with this form must not use the "no-referrer" policy: the
 * request would carry no origin and the server would refuse it (docs/decisions/0031).
 */
export function GoogleForm({
  next,
  label,
  error,
}: {
  next: string;
  label: string;
  error?: string;
}) {
  const [opening, setOpening] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const sent = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  function ready() {
    clearTimeout(timer.current);
    sent.current = false;
    setOpening(false);
  }

  useEffect(() => {
    // Back from Google can show this page as it was left, still opening.
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) ready();
    };
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener("pageshow", restored);
      clearTimeout(timer.current);
    };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sent.current) return;
    sent.current = true;
    setOpening(true);
    setUnreachable(false);
    try {
      await signInWithGoogle(new FormData(event.currentTarget));
    } catch (failure) {
      if (!isRedirect(failure)) {
        ready();
        setUnreachable(true);
        return;
      }
    }
    timer.current = setTimeout(ready, giveUpAfter);
  }

  const message = unreachable ? connectionError : opening ? undefined : error;
  return (
    <form action={signInWithGoogle} onSubmit={submit} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      {message ? (
        <p role="alert" className="rounded-sm bg-danger-bg px-3 py-2 text-small text-danger">
          {message}
        </p>
      ) : null}
      <Button
        type="submit"
        size="lg"
        aria-busy={opening || undefined}
        aria-disabled={opening || undefined}
        className="w-full"
      >
        <GoogleMark />
        {opening ? "Opening Google" : label}
      </Button>
    </form>
  );
}

/** The action answers by leaving for Google, which reaches the caller as a thrown redirect. */
function isRedirect(failure: unknown): boolean {
  try {
    unstable_rethrow(failure);
    return false;
  } catch {
    return true;
  }
}
