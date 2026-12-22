import { after } from "next/server";

type Cause = { code?: string; constraint_name?: string } | undefined;

/**
 * Records an error that an action caught and answered with a message, in the logs and as an
 * alert (docs/decisions/0016-error-alerts.md). Only the error's name and codes are logged,
 * because a database error can repeat what a person typed.
 */
export function logFailure(where: string, error: unknown): void {
  const cause = (
    error instanceof Error && error.cause instanceof Error ? error.cause : error
  ) as Cause;
  console.error(where, {
    name: error instanceof Error ? error.name : typeof error,
    code: cause?.code,
    constraint: cause?.constraint_name,
  });
  if (!process.env.SENTRY_DSN) return;
  try {
    // Sent after the person has their answer.
    after(() => sendAlert(where, error));
  } catch {
    // Not during a request.
    void sendAlert(where, error);
  }
}

async function sendAlert(where: string, error: unknown): Promise<void> {
  try {
    const { captureException, flush } = await import("@sentry/nextjs");
    captureException(error, { tags: { where } });
    await flush(2_000);
  } catch (failure) {
    console.error("Error alerts failed", {
      name: failure instanceof Error ? failure.name : "unknown",
    });
  }
}
