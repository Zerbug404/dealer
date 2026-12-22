import type { Instrumentation } from "next";
import { cleanEvent, errorReference } from "@/lib/error-report";

// Error alerts (docs/decisions/0016-error-alerts.md). Without a DSN nothing is loaded. A
// failure here is only logged: alerts must never stop the site from starting or answering.
const dsn = process.env.SENTRY_DSN;

function logFailure(error: unknown) {
  console.error("Error alerts failed", { name: error instanceof Error ? error.name : "unknown" });
}

export async function register() {
  if (!dsn || process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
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
  } catch (error) {
    logFailure(error);
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (!dsn || process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { captureRequestError } = await import("@sentry/nextjs");
    // Never the address or headers: they hold order links and sign-in cookies.
    const safe = { path: context.routePath, method: request.method, headers: {} };
    captureRequestError(error, safe, context);
  } catch (failure) {
    logFailure(failure);
  }
};
