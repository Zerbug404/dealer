import type { Instrumentation } from "next";
import { cleanEvent, errorReference } from "@/lib/error-report";

// Error alerts (docs/decisions/0016-error-alerts.md). Without a DSN nothing is loaded.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

export async function register() {
  if (!dsn || process.env.NEXT_RUNTIME !== "nodejs") return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init({
    dsn,
    environment: process.env.VERCEL_ENV ?? "production",
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    // Errors only: no tracing, and none of the parts that watch requests and queries.
    enableOpenTelemetrySetup: false,
    defaultIntegrations: false,
    integrations: [
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
      Sentry.onUnhandledRejectionIntegration({ mode: "none" }),
    ],
    sendClientReports: false,
    // Without this Sentry records the address a report came from.
    dataCollection: { userInfo: false },
    beforeSend: (event, hint) => cleanEvent(event, errorReference(hint.originalException)),
  });
}

export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!dsn || process.env.NEXT_RUNTIME !== "nodejs") return;
  const { captureRequestError } = await import("@sentry/nextjs");
  captureRequestError(...args);
};
