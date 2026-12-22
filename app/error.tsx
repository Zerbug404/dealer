"use client";

import Link from "next/link";
import { Button, buttonClasses } from "@/ui/button";
import { StatusPage } from "@/ui/status-page";

/** Shown when a page outside the workspace fails. The workspace has its own. */
export default function AppError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <StatusPage
      title="Something went wrong"
      description="This page did not load. Try again."
      reference={error.digest}
    >
      <Button onClick={retry}>Try again</Button>
      <Link href="/" className={buttonClasses({ variant: "ghost" })}>
        Home
      </Link>
    </StatusPage>
  );
}
