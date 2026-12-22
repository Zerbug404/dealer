"use client";

import { Button } from "@/ui/button";
import { useCrashReport } from "@/ui/use-crash-report";

/** A store page that failed to load; the store header stays in place. */
export default function StoreError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useCrashReport(error);
  return (
    <div className="flex flex-col items-start gap-4 rounded-lg border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-title-sm font-semibold text-text">This page did not load</h2>
        <p className="text-body-lg text-text-secondary">Check your connection and try again.</p>
      </div>
      <Button onClick={retry}>Try again</Button>
      {error.digest ? (
        <p className="text-small text-text-secondary">
          Reference <span className="font-mono">{error.digest}</span>
        </p>
      ) : null}
    </div>
  );
}
