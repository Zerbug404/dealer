"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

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
 * Cloudflare's check that a guest is a person (docs/specs/M4-orders.md, ticket 9).
 * Reports each token, or null when it expires or fails; a new `round` asks for a fresh
 * token, since each one is good for a single order.
 */
export function TurnstileCheck({
  siteKey,
  round,
  onToken,
}: {
  siteKey: string;
  round: number;
  onToken: (token: string | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const widget = useRef<string | null>(null);
  const report = useRef(onToken);
  const [loaded, setLoaded] = useState(() => typeof window !== "undefined" && !!window.turnstile);

  useEffect(() => {
    report.current = onToken;
  }, [onToken]);

  useEffect(() => {
    if (!loaded || !box.current || !window.turnstile) return;
    const turnstile = window.turnstile;
    const id = turnstile.render(box.current, {
      sitekey: siteKey,
      action: "checkout",
      size: "flexible",
      theme: "light",
      callback: (token) => report.current(token),
      "expired-callback": () => report.current(null),
      "error-callback": () => report.current(null),
    });
    widget.current = id;
    return () => {
      widget.current = null;
      turnstile.remove(id);
    };
  }, [loaded, siteKey]);

  useEffect(() => {
    if (round > 0 && widget.current) {
      report.current(null);
      window.turnstile?.reset(widget.current);
    }
  }, [round]);

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setLoaded(true)}
      />
      <div ref={box} className="min-h-touch" />
    </>
  );
}
