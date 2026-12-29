"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import type { TurnstileAction } from "@/lib/turnstile";

type Turnstile = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      size: "flexible";
      theme: "light";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

/**
 * Cloudflare's check that a visitor is a person (docs/specs/M4-orders.md, ticket 9).
 * Reports each token, or null when it expires, fails or goes away; a new `round` asks
 * for a fresh token, since each one is good for sending once. A new `nudge` (the visitor
 * pressed the button too early) brings the check into view with a line saying what to do.
 */
export function TurnstileCheck({
  siteKey,
  action,
  round,
  nudge,
  onToken,
}: {
  siteKey: string;
  /** The form it is on. The server refuses a token from another one. */
  action: TurnstileAction;
  round: number;
  nudge: number;
  onToken: (token: string | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const handledRound = useRef(round);
  const report = useRef(onToken);
  const [loaded, setLoaded] = useState(() => typeof window !== "undefined" && !!window.turnstile);
  const [failed, setFailed] = useState(false);
  const [passed, setPassed] = useState(false);

  useEffect(() => {
    report.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!loaded || !box.current || !window.turnstile) return;
    const turnstile = window.turnstile;
    const id = turnstile.render(box.current, {
      sitekey: siteKey,
      action,
      size: "flexible",
      theme: "light",
      callback: (token) => {
        setFailed(false);
        setPassed(true);
        report.current(token);
      },
      "expired-callback": () => {
        setPassed(false);
        report.current(null);
      },
      "error-callback": () => {
        setPassed(false);
        setFailed(true);
        report.current(null);
      },
    });
    widget.current = id;
    return () => {
      widget.current = null;
      turnstile.remove(id);
      report.current(null);
    };
  }, [loaded, siteKey, action]);

  useEffect(() => {
    if (round === handledRound.current) return;
    handledRound.current = round;
    setPassed(false);
    report.current(null);
    if (widget.current) window.turnstile?.reset(widget.current);
  }, [round]);

  useEffect(() => {
    if (nudge > 0) box.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [nudge]);

  const message = failed
    ? "The security check could not load. Reload the page to try again."
    : nudge > 0 && !passed
      ? "Wait for the security check to finish, then try again."
      : null;

  return (
    <div className="flex flex-col gap-2">
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setLoaded(true)}
        onError={() => setFailed(true)}
      />
      <div ref={box} className={failed ? "hidden" : "min-h-16 w-full"} />
      <p
        role="status"
        className={
          failed
            ? "rounded-md bg-danger-bg px-4 py-3 text-body text-text"
            : "text-small text-text-secondary empty:hidden"
        }
      >
        {message}
      </p>
    </div>
  );
}
