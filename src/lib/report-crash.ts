"use client";

import { cleanEvent, errorReference } from "./error-report";

let started = false;

/**
 * Sends an alert for a page that crashed in the browser. Sentry's package is downloaded
 * only then, so it never slows down a page that works. Off without a DSN.
 */
export async function reportCrash(error: Error): Promise<void> {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  // An error with a reference happened on the server, which has reported it already.
  if (!dsn || errorReference(error) !== undefined) return;
  try {
    const Sentry = await import("@sentry/nextjs");
    if (!started) {
      started = true;
      Sentry.init({
        dsn,
        environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? "production",
        // No sessions, page addresses, clicks or typing: only the error handed over below.
        defaultIntegrations: false,
        integrations: [Sentry.linkedErrorsIntegration(), Sentry.dedupeIntegration()],
        sendClientReports: false,
        // Without this Sentry records the address a report came from.
        dataCollection: { userInfo: false },
        beforeSend: (event) => cleanEvent(event),
      });
    }
    Sentry.captureException(error);
  } catch {
    // Offline or blocked. The error page already says what to do.
  }
}
